//! Talks to a PN532 over a serial port. Frames, commands and times are those of the NXP PN532 User Manual
//! (UM0701-02); the numbers in the comments are its sections.

use std::{
    io::{ErrorKind, Read, Write},
    time::{Duration, Instant},
};

use serialport::SerialPort;

use super::ReadError;

/// Longer than any command here takes: the PN532 gives up on a silent card much earlier.
const ANSWER_TIME: Duration = Duration::from_millis(1500);
const ACK: [u8; 6] = [0x00, 0x00, 0xff, 0x00, 0xff, 0x00];

/// Sends a command to the reader and gives back its answer, without the code of the command.
pub trait Link {
    fn command(&mut self, data: &[u8]) -> Result<Vec<u8>, ReadError>;
}

#[derive(Debug, PartialEq)]
enum Frame {
    Ack,
    /// The PN532 did not understand the command.
    Error,
    Data(Vec<u8>),
}

/// A command as it goes on the line (6.2.1.1). All those used here are short.
fn encode(data: &[u8]) -> Vec<u8> {
    let length = data.len() as u8 + 1;
    let sum = data.iter().fold(0xd4u8, |sum, byte| sum.wrapping_add(*byte));
    let mut frame = vec![0x00, 0x00, 0xff, length, length.wrapping_neg(), 0xd4];
    frame.extend_from_slice(data);
    frame.extend([sum.wrapping_neg(), 0x00]);
    frame
}

/// Takes the first complete frame out of what arrived. Bytes that are not part of a frame are skipped.
fn take_frame(buffer: &mut Vec<u8>) -> Option<Frame> {
    loop {
        let start = buffer.windows(2).position(|pair| pair == [0x00, 0xff])? + 2;
        let body = buffer.get(start..)?;
        let (length, head) = match *body {
            [0x00, 0xff, ..] => {
                buffer.drain(..start + 2);
                return Some(Frame::Ack);
            }
            [0xff, 0xff, high, low, check, ..] if high.wrapping_add(low).wrapping_add(check) == 0 => {
                (usize::from(high) << 8 | usize::from(low), 5)
            }
            [0xff, 0xff, ..] if body.len() < 5 => return None,
            [length, check, ..] if length.wrapping_add(check) == 0 => (usize::from(length), 2),
            [_, _, ..] => {
                buffer.drain(..start);
                continue;
            }
            _ => return None,
        };
        let data = body.get(head..head + length + 1)?.to_vec();
        buffer.drain(..start + head + length + 1);
        if data.iter().fold(0u8, |sum, byte| sum.wrapping_add(*byte)) != 0 {
            continue;
        }
        return Some(match data[..length] {
            [0xd5, ref answer @ ..] => Frame::Data(answer.to_vec()),
            _ => Frame::Error,
        });
    }
}

pub struct Pn532 {
    port: Box<dyn SerialPort>,
    buffer: Vec<u8>,
}

impl Pn532 {
    /// Opens the port and wakes the chip. `None` when what is connected there is not a PN532.
    pub fn open(name: &str) -> Result<Option<Self>, ReadError> {
        let port = serialport::new(name, 115_200)
            .timeout(Duration::from_millis(20))
            .open()
            .map_err(|error| ReadError::with("readerBusy", format!("{name}: {error}")))?;
        let mut reader = Self { port, buffer: Vec::new() };
        for _ in 0..3 {
            // After power on it sleeps: a long preamble wakes it (7.2.11), and SAMConfiguration, normal mode, starts it.
            let mut wake = vec![0x55, 0x55];
            wake.resize(16, 0);
            wake.extend(encode(&[0x14, 0x01]));
            if reader.exchange(&wake, 0x14, Duration::from_millis(300)).is_err() {
                continue;
            }
            let Ok(version) = reader.command(&[0x02]) else { continue };
            // GetFirmwareVersion starts with the kind of chip.
            return Ok((version.first() == Some(&0x32)).then_some(reader));
        }
        Ok(None)
    }

    fn exchange(&mut self, bytes: &[u8], code: u8, time: Duration) -> Result<Vec<u8>, ReadError> {
        let gone = |error: std::io::Error| ReadError::with("noNfc", error.to_string());
        let _ = self.port.clear(serialport::ClearBuffer::Input);
        self.buffer.clear();
        self.port.write_all(bytes).map_err(gone)?;
        let end = Instant::now() + time;
        let mut chunk = [0u8; 300];
        while Instant::now() < end {
            match self.port.read(&mut chunk) {
                Ok(count) => self.buffer.extend_from_slice(&chunk[..count]),
                Err(error) if matches!(error.kind(), ErrorKind::TimedOut | ErrorKind::Interrupted) => {}
                Err(error) => return Err(gone(error)),
            }
            while let Some(frame) = take_frame(&mut self.buffer) {
                match frame {
                    Frame::Data(data) if data.first() == Some(&(code + 1)) => return Ok(data[1..].to_vec()),
                    Frame::Error => return Err(ReadError::with("unexpected", format!("PN532 refused command {code:02X}"))),
                    _ => {}
                }
            }
        }
        // An ACK from this side stops the command that is still running (6.2.1.3).
        self.port.write_all(&ACK).map_err(gone)?;
        Err(ReadError::new("readerSilent"))
    }
}

impl Link for Pn532 {
    fn command(&mut self, data: &[u8]) -> Result<Vec<u8>, ReadError> {
        self.exchange(&encode(data), data[0], ANSWER_TIME)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_frames_like_the_manual() {
        // GetFirmwareVersion
        assert_eq!(encode(&[0x02]), [0x00, 0x00, 0xff, 0x02, 0xfe, 0xd4, 0x02, 0x2a, 0x00]);
    }

    #[test]
    fn reads_what_a_real_pn532_answered() {
        let mut bytes = vec![0x00, 0x00, 0xff, 0x00, 0xff, 0x00, 0x00, 0x00, 0xff, 0x06, 0xfa, 0xd5, 0x03, 0x32, 0x01, 0x06, 0x07, 0xe8];
        assert_eq!(take_frame(&mut bytes), Some(Frame::Ack));
        assert_eq!(take_frame(&mut bytes), Some(Frame::Data(vec![0x03, 0x32, 0x01, 0x06, 0x07])));
        assert_eq!(take_frame(&mut bytes), None);
    }

    #[test]
    fn waits_for_the_rest_and_skips_damaged_frames() {
        let whole = [0x00, 0xff, 0x02, 0xfe, 0xd5, 0x15, 0x16];
        for end in 0..whole.len() {
            assert_eq!(take_frame(&mut whole[..end].to_vec()), None, "{end} bytes");
        }
        let mut damaged = vec![0x00, 0xff, 0x02, 0xfe, 0xd5, 0x15, 0x17];
        damaged.extend(whole);
        assert_eq!(take_frame(&mut damaged), Some(Frame::Data(vec![0x15])));
        assert_eq!(take_frame(&mut vec![0x00, 0xff, 0x01, 0xff, 0x7f, 0x81]), Some(Frame::Error));
        // Extended frame
        assert_eq!(take_frame(&mut vec![0x00, 0xff, 0xff, 0xff, 0x00, 0x02, 0xfe, 0xd5, 0x15, 0x16]), Some(Frame::Data(vec![0x15])));
    }
}
