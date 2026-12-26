//! Reads everything a card gives, without writing. It returns the answers as they are: what they mean is decided in
//! `packages/core/src/reading.js`, as for the readings of the Android app.

use std::collections::BTreeMap;

use serde::Serialize;

use super::{pn532::Link, ReadError};

type Answer<T> = Result<T, ReadError>;

/// See `Reading` in `packages/core/src/reading.js`.
#[derive(Debug, Default, Serialize)]
pub struct Reading {
    pub kind: &'static str,
    pub uid: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub atqa: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sak: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sectors: Option<u8>,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub blocks: BTreeMap<u8, String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub keys: Vec<SectorKeys>,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub pages: BTreeMap<u8, String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub signature: Option<String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub counters: Vec<Counter>,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SectorKeys {
    pub sector: u8,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key_a: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key_b: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct Counter {
    pub index: u8,
    pub value: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tearing: Option<String>,
}

pub type Key = [u8; 6];

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02X}")).collect()
}

struct TypeA {
    atqa: [u8; 2],
    sak: u8,
    uid: Vec<u8>,
}

/// Sectors of a MIFARE Classic, from its SAK (NXP AN10833).
fn sectors_of(sak: u8) -> Option<u8> {
    match sak {
        0x09 => Some(5),
        0x01 | 0x08 | 0x28 | 0x88 => Some(16),
        0x19 => Some(32),
        0x18 | 0x38 => Some(40),
        _ => None,
    }
}

const fn first_block(sector: u8) -> u8 {
    if sector < 32 { sector * 4 } else { 128 + (sector - 32) * 16 }
}
const fn block_count(sector: u8) -> u8 {
    if sector < 32 { 4 } else { 16 }
}

pub struct CardReader<'a> {
    link: &'a mut dyn Link,
    is_cancelled: &'a dyn Fn() -> bool,
    /// How many sectors, pages or blocks were read, and how many there are (0 when unknown).
    on_progress: &'a dyn Fn(u32, u32),
    /// UID of a card that was already read: it is left alone until it goes away.
    skip: Option<String>,
    /// Searches in a row that did not find it.
    misses: u8,
}

/// A card that lies still can miss a search or two.
const GONE_AFTER: u8 = 4;

impl<'a> CardReader<'a> {
    pub fn new(link: &'a mut dyn Link, is_cancelled: &'a dyn Fn() -> bool, on_progress: &'a dyn Fn(u32, u32)) -> Answer<Self> {
        // No automatic RATS (7.2.9): a card that also speaks ISO 14443-4 would stop answering as a MIFARE Classic.
        link.command(&[0x12, 0x04])?;
        // One try for each search, or the PN532 waits for a card for ever and cannot be stopped (7.3.1, item 5).
        link.command(&[0x32, 0x05, 0xff, 0x01, 0x01])?;
        Ok(Self { link, is_cancelled, on_progress, skip: None, misses: 0 })
    }

    pub fn skipping(mut self, uid: Option<String>) -> Self {
        self.skip = uid;
        self
    }

    /// Whether this is the card to leave alone. Any other card, or none for a while, ends the wait.
    fn is_skipped(&mut self, uid: Option<&[u8]>) -> bool {
        let is_same = uid.is_some_and(|uid| self.skip.as_deref() == Some(hex(uid).as_str()));
        self.misses = if is_same { 0 } else { self.misses.saturating_add(1) };
        if (uid.is_some() && !is_same) || self.misses >= GONE_AFTER {
            self.skip = None;
        }
        is_same
    }

    fn check_cancelled(&self) -> Answer<()> {
        if (self.is_cancelled)() { Err(ReadError::new("cancelled")) } else { Ok(()) }
    }

    /// Looks once for a card and reads it.
    pub fn poll(&mut self, keys: &[Key]) -> Answer<Option<Reading>> {
        self.check_cancelled()?;
        if let Some(card) = self.select_a()? {
            if self.is_skipped(Some(&card.uid)) {
                return Ok(None);
            }
            let mut reading = Reading { uid: hex(&card.uid), atqa: Some(hex(&card.atqa)), sak: Some(card.sak), ..Reading::default() };
            if let Some(sectors) = sectors_of(card.sak) {
                self.read_classic(&card, sectors, keys, &mut reading)?;
            } else if card.sak == 0 {
                self.read_pages(&card, &mut reading)?;
            } else {
                return Err(ReadError::new("unsupportedCard"));
            }
            return Ok(Some(reading));
        }
        self.check_cancelled()?;
        let found = self.select_st()?;
        if self.is_skipped(found.as_deref()) {
            return Ok(None);
        }
        let Some(uid) = found else { return Ok(None) };
        self.read_st(uid).map(Some)
    }

    /// Sends bytes to the card as they are; the PN532 adds and checks the CRC (7.3.9). `None` when there is no good answer.
    fn send(&mut self, bytes: &[u8]) -> Answer<Option<Vec<u8>>> {
        self.exchange(&[0x42], bytes)
    }

    /// InDataExchange with the only card there is: the PN532 also does the encryption of MIFARE Classic (7.3.8).
    fn send_mifare(&mut self, bytes: &[u8]) -> Answer<Option<Vec<u8>>> {
        self.exchange(&[0x40, 0x01], bytes)
    }

    fn exchange(&mut self, command: &[u8], bytes: &[u8]) -> Answer<Option<Vec<u8>>> {
        let answer = self.link.command(&[command, bytes].concat())?;
        // The low six bits of the status are the error (7.1).
        Ok(answer.split_first().filter(|(status, _)| *status & 0x3f == 0).map(|(_, data)| data.to_vec()))
    }

    // ISO 14443 type A

    /// InListPassiveTarget at 106 kbps (7.3.5).
    fn select_a(&mut self) -> Answer<Option<TypeA>> {
        let answer = self.link.command(&[0x4a, 0x01, 0x00])?;
        let [1, _, high, low, sak, length, rest @ ..] = &answer[..] else { return Ok(None) };
        let uid = rest.get(..usize::from(*length)).filter(|uid| uid.len() >= 4);
        Ok(uid.map(|uid| TypeA { atqa: [*high, *low], sak: *sak, uid: uid.to_vec() }))
    }

    /// A refusal puts the card to sleep: selecting it again wakes it, and tells a refusal from a card that is gone.
    fn select_again(&mut self, card: &TypeA) -> Answer<()> {
        for _ in 0..5 {
            self.check_cancelled()?;
            if let Some(found) = self.select_a()? {
                // Some cards make up a new UID each time, always starting with 08.
                let is_random = card.uid.len() == 4 && card.uid[0] == 0x08;
                return if found.uid == card.uid || is_random { Ok(()) } else { Err(ReadError::new("cardLost")) };
            }
        }
        Err(ReadError::new("cardLost"))
    }

    // MIFARE Classic

    fn read_classic(&mut self, card: &TypeA, sectors: u8, keys: &[Key], reading: &mut Reading) -> Answer<()> {
        // Cards often use the same few keys, so those that worked are tried first.
        let mut order = keys.to_vec();
        for sector in 0..sectors {
            (self.on_progress)(sector.into(), sectors.into());
            let mut found = SectorKeys { sector, ..SectorKeys::default() };
            for is_b in [false, true] {
                let Some(key) = self.find_key(card, sector, &mut order, is_b)? else { continue };
                self.read_sector(card, sector, &key, is_b, &mut reading.blocks)?;
                *(if is_b { &mut found.key_b } else { &mut found.key_a }) = Some(hex(&key));
            }
            reading.keys.push(found);
        }
        (self.on_progress)(sectors.into(), sectors.into());
        reading.kind = "classic";
        reading.sectors = Some(sectors);
        Ok(())
    }

    fn find_key(&mut self, card: &TypeA, sector: u8, order: &mut [Key], is_b: bool) -> Answer<Option<Key>> {
        for at in 0..order.len() {
            self.check_cancelled()?;
            if self.log_in(card, sector, &order[at], is_b)? {
                order[..=at].rotate_right(1);
                return Ok(Some(order[0]));
            }
        }
        Ok(None)
    }

    fn log_in(&mut self, card: &TypeA, sector: u8, key: &Key, is_b: bool) -> Answer<bool> {
        let mut command = vec![if is_b { 0x61 } else { 0x60 }, first_block(sector)];
        command.extend(key);
        // With a UID of 7 bytes, those of the last selection count (NXP AN10927).
        command.extend(&card.uid[card.uid.len() - 4..]);
        let is_open = self.send_mifare(&command)?.is_some();
        if !is_open {
            self.select_again(card)?;
        }
        Ok(is_open)
    }

    /// Reads the blocks that are still missing. A block the key cannot read ends the session, so it logs in again.
    fn read_sector(&mut self, card: &TypeA, sector: u8, key: &Key, is_b: bool, blocks: &mut BTreeMap<u8, String>) -> Answer<()> {
        let first = first_block(sector);
        for block in first..=first + (block_count(sector) - 1) {
            if blocks.contains_key(&block) {
                continue;
            }
            self.check_cancelled()?;
            match self.send_mifare(&[0x30, block])? {
                Some(bytes) if bytes.len() == 16 => {
                    blocks.insert(block, hex(&bytes));
                }
                _ => {
                    self.select_again(card)?;
                    if !self.log_in(card, sector, key, is_b)? {
                        return Ok(());
                    }
                }
            }
        }
        Ok(())
    }

    // MIFARE Ultralight and NTAG

    /// Sends a command. A refusal is four bits long, and may come as an error or as one byte.
    fn ask(&mut self, card: &TypeA, command: &[u8]) -> Answer<Option<Vec<u8>>> {
        let answer = self.send(command)?.filter(|bytes| !matches!(bytes[..], [] | [0 | 1 | 4 | 5]));
        if answer.is_none() {
            self.select_again(card)?;
        }
        Ok(answer)
    }

    fn read_pages(&mut self, card: &TypeA, reading: &mut Reading) -> Answer<()> {
        let version = self.ask(card, &[0x60])?.filter(|bytes| bytes.len() == 8);
        if version.is_some() {
            reading.signature = self.ask(card, &[0x3c, 0x00])?.filter(|bytes| bytes.len() == 32).map(|bytes| hex(&bytes));
        }
        // Each READ gives four pages. The card refuses the first address after its memory.
        for page in (0..=252).step_by(4) {
            self.check_cancelled()?;
            let Some(bytes) = self.ask(card, &[0x30, page])?.filter(|bytes| bytes.len() == 16) else { break };
            reading.pages.insert(page, hex(&bytes));
            (self.on_progress)(u32::from(page) + 4, 0);
        }
        if reading.pages.is_empty() {
            return Err(ReadError::new("cardLost"));
        }
        if version.is_some() {
            for index in 0..3 {
                let Some(value) = self.ask(card, &[0x39, index])?.filter(|bytes| bytes.len() == 3) else { continue };
                let tearing = self.ask(card, &[0x3e, index])?.filter(|bytes| bytes.len() == 1).map(|bytes| hex(&bytes));
                reading.counters.push(Counter { index, value: hex(&value), tearing });
            }
        }
        reading.version = version.map(|bytes| hex(&bytes));
        reading.kind = "pages";
        Ok(())
    }

    // ST SRI, SRIX, SRT and ST25TB: type B, with commands of their own

    /// Selects the card and gives its UID, most significant byte first.
    fn select_st(&mut self) -> Answer<Option<Vec<u8>>> {
        // The field goes off, so a card that was already selected starts again.
        self.link.command(&[0x32, 0x01, 0x00])?;
        self.link.command(&[0x32, 0x01, 0x01])?;
        // The PN532 cannot select these cards, but raw commands use the modulation of the last search (7.3.9).
        if self.link.command(&[0x4a, 0x01, 0x03, 0x00])?.first() != Some(&0) {
            return Err(ReadError::new("unsupportedCard"));
        }
        // Type B with CRC, and a modulation depth these cards understand: CIU_TxMode, CIU_RxMode, CIU_CWGsP and
        // CIU_ModGsP, with the values of libnfc.
        self.link.command(&[0x08, 0x63, 0x02, 0x83, 0x63, 0x03, 0x83, 0x63, 0x18, 0x3f, 0x63, 0x19, 0x12])?;
        // INITIATE, SELECT and GET_UID
        let Some(chip) = self.send(&[0x06, 0x00])?.filter(|bytes| bytes.len() == 1) else { return Ok(None) };
        if self.send(&[0x0e, chip[0]])?.as_ref() != Some(&chip) {
            return Ok(None);
        }
        Ok(self.send(&[0x0b])?.filter(|bytes| bytes.len() == 8).map(|bytes| bytes.into_iter().rev().collect()))
    }

    /// READ_BLOCK. A silence can be a block that does not exist or a bad moment, so it asks again from the start.
    fn read_st_block(&mut self, uid: &[u8], block: u8) -> Answer<Option<Vec<u8>>> {
        for _ in 0..3 {
            self.check_cancelled()?;
            if let Some(bytes) = self.send(&[0x08, block])?.filter(|bytes| bytes.len() == 4) {
                return Ok(Some(bytes));
            }
            let mut found = None;
            for _ in 0..5 {
                found = self.select_st()?;
                if found.is_some() {
                    break;
                }
            }
            if found.as_deref() != Some(uid) {
                return Err(ReadError::new("cardLost"));
            }
        }
        Ok(None)
    }

    fn read_st(&mut self, uid: Vec<u8>) -> Answer<Reading> {
        let mut reading = Reading { kind: "st25tb", uid: hex(&uid), ..Reading::default() };
        // The largest have 128 blocks; the others stop answering earlier. Block 255 holds the lock bits.
        for block in (0..128).chain([255]) {
            match self.read_st_block(&uid, block)? {
                Some(bytes) => {
                    reading.blocks.insert(block, hex(&bytes));
                }
                None if block < 255 => {
                    if let Some(bytes) = self.read_st_block(&uid, 255)? {
                        reading.blocks.insert(255, hex(&bytes));
                    }
                    break;
                }
                None => {}
            }
            (self.on_progress)(reading.blocks.len() as u32, 0);
        }
        if reading.blocks.is_empty() { Err(ReadError::new("cardLost")) } else { Ok(reading) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    enum Card {
        Classic { sak: u8, key_a: Key, key_b: Key },
        Ntag { pages: u8 },
        St { blocks: u8 },
        TypeB,
        Phone,
    }

    /// A PN532 with a card on it, as far as the commands used here go.
    struct Fake {
        card: Option<Card>,
        is_selected: bool,
        open_sector: Option<u8>,
        /// The card is taken away after this many commands.
        leaves_after: usize,
        writes: usize,
    }

    impl Fake {
        fn with(card: Card) -> Self {
            Self { card: Some(card), is_selected: false, open_sector: None, leaves_after: usize::MAX, writes: 0 }
        }
        fn refuse(&mut self) -> Vec<u8> {
            self.is_selected = false;
            self.open_sector = None;
            vec![0x01]
        }
        fn card_answer(&mut self, data: &[u8]) -> Option<Vec<u8>> {
            if !self.is_selected && !matches!(self.card, Some(Card::St { .. })) {
                return None;
            }
            match (self.card.as_ref()?, data) {
                (Card::Classic { key_a, key_b, .. }, [kind @ (0x60 | 0x61), block, rest @ ..]) => {
                    assert_eq!(rest[6..], [0xaa, 0xbb, 0xcc, 0xdd]);
                    let key = if *kind == 0x60 { key_a } else { key_b };
                    if rest[..6] != key[..] {
                        return None;
                    }
                    self.open_sector = Some(if *block < 128 { block / 4 } else { 32 + (block - 128) / 16 });
                    Some(vec![])
                }
                (Card::Classic { .. }, [0x30, block]) => {
                    let sector = if *block < 128 { block / 4 } else { 32 + (block - 128) / 16 };
                    // Block 5 cannot be read by anyone.
                    (self.open_sector == Some(sector) && *block != 5).then(|| vec![*block; 16])
                }
                (Card::Ntag { .. }, [0x60]) => Some(vec![0x00, 0x04, 0x04, 0x02, 0x01, 0x00, 0x0f, 0x03]),
                (Card::Ntag { .. }, [0x3c, 0]) => Some(vec![7; 32]),
                (Card::Ntag { pages }, [0x30, page]) if page < pages => Some((0..4).flat_map(|i| [(page + i) % pages; 4]).collect()),
                (Card::Ntag { .. }, [0x39, 2]) => Some(vec![5, 0, 0]),
                (Card::Ntag { .. }, [0x3e, 2]) => Some(vec![0xbd]),
                (Card::St { .. }, [0x06, 0x00]) => Some(vec![0xea]),
                (Card::St { .. }, [0x0e, 0xea]) => Some(vec![0xea]),
                (Card::St { .. }, [0x0b]) => Some(vec![0x05, 0x04, 0x03, 0x02, 0x01, 0x1c, 0x02, 0xd0]),
                (Card::St { blocks }, [0x08, block]) if block < blocks || *block == 255 => Some(vec![*block; 4]),
                _ => None,
            }
        }
    }

    impl Link for Fake {
        fn command(&mut self, data: &[u8]) -> Answer<Vec<u8>> {
            if self.leaves_after == 0 {
                self.card = None;
            }
            self.leaves_after = self.leaves_after.saturating_sub(1);
            let card_bytes = match data {
                [0x40, 0x01, rest @ ..] | [0x42, rest @ ..] => rest,
                _ => &[],
            };
            // WRITE, COMPATIBILITY WRITE, value commands and WRITE_BLOCK of any of these cards
            if matches!(card_bytes, [0xa0 | 0xa2 | 0xb0 | 0xc0 | 0xc1 | 0xc2 | 0x09, ..]) {
                self.writes += 1;
            }
            Ok(match data {
                [0x4a, 1, 0] => {
                    let (sak, uid): (u8, &[u8]) = match self.card {
                        Some(Card::Classic { sak, .. }) => (sak, &[0xaa, 0xbb, 0xcc, 0xdd]),
                        Some(Card::Ntag { .. }) => (0, &[4, 1, 2, 3, 4, 5, 6]),
                        Some(Card::Phone) => (0x20, &[8, 1, 2, 3]),
                        _ => return Ok(vec![0]),
                    };
                    self.is_selected = true;
                    self.open_sector = None;
                    [&[1, 1, 0x00, 0x04, sak, uid.len() as u8], uid].concat()
                }
                [0x4a, 1, 3, 0] => vec![u8::from(matches!(self.card, Some(Card::TypeB)))],
                [0x40 | 0x42, ..] => match self.card_answer(card_bytes) {
                    Some(bytes) => [vec![0], bytes].concat(),
                    None => self.refuse(),
                },
                _ => vec![],
            })
        }
    }

    const FF: Key = [0xff; 6];
    const MAD: Key = [0xa0, 0xa1, 0xa2, 0xa3, 0xa4, 0xa5];

    fn read(fake: &mut Fake, keys: &[Key]) -> Answer<Option<Reading>> {
        let result = CardReader::new(fake, &|| false, &|_, _| {}).and_then(|mut reader| reader.poll(keys));
        assert_eq!(fake.writes, 0);
        result
    }

    #[test]
    fn reads_a_classic_and_goes_on_after_a_refused_block() {
        for (sak, sectors, blocks) in [(0x09, 5, 20), (0x08, 16, 64), (0x18, 40, 256)] {
            let reading = read(&mut Fake::with(Card::Classic { sak, key_a: FF, key_b: MAD }), &[MAD, FF]).unwrap().unwrap();
            assert_eq!((reading.kind, reading.sectors, reading.uid.as_str()), ("classic", Some(sectors), "AABBCCDD"));
            assert_eq!(reading.atqa.as_deref(), Some("0004"));
            assert_eq!(reading.blocks.len(), blocks - 1);
            assert!(!reading.blocks.contains_key(&5));
            assert!(reading.keys.iter().all(|keys| keys.key_a == Some(hex(&FF)) && keys.key_b == Some(hex(&MAD))));
        }
    }

    #[test]
    fn a_classic_without_known_keys_gives_no_blocks() {
        let reading = read(&mut Fake::with(Card::Classic { sak: 8, key_a: [1; 6], key_b: [2; 6] }), &[FF, MAD]).unwrap().unwrap();
        assert!(reading.blocks.is_empty());
        assert_eq!(reading.keys.len(), 16);
    }

    #[test]
    fn reads_an_ntag() {
        let reading = read(&mut Fake::with(Card::Ntag { pages: 45 }), &[]).unwrap().unwrap();
        assert_eq!((reading.kind, reading.version.as_deref()), ("pages", Some("0004040201000F03")));
        assert_eq!(reading.pages.keys().last(), Some(&44));
        assert_eq!(reading.counters.len(), 1);
        assert_eq!((reading.counters[0].index, reading.counters[0].tearing.as_deref()), (2, Some("BD")));
        assert_eq!(reading.signature.map(|text| text.len()), Some(64));
    }

    #[test]
    fn reads_st_cards_of_each_size() {
        for blocks in [16, 64, 128] {
            let reading = read(&mut Fake::with(Card::St { blocks }), &[]).unwrap().unwrap();
            assert_eq!((reading.kind, reading.uid.as_str()), ("st25tb", "D0021C0102030405"));
            assert_eq!(reading.blocks.len(), usize::from(blocks) + 1);
            assert_eq!(reading.blocks[&255], "FFFFFFFF");
        }
    }

    #[test]
    fn tells_what_is_wrong() {
        let code = |mut fake: Fake| read(&mut fake, &[FF]).unwrap_err().code;
        assert_eq!(code(Fake::with(Card::Phone)), "unsupportedCard");
        assert_eq!(code(Fake::with(Card::TypeB)), "unsupportedCard");
        for card in [Card::Classic { sak: 8, key_a: FF, key_b: FF }, Card::Ntag { pages: 45 }, Card::St { blocks: 128 }] {
            assert_eq!(code(Fake { leaves_after: 12, ..Fake::with(card) }), "cardLost");
        }
        assert!(read(&mut Fake { card: None, ..Fake::with(Card::Phone) }, &[]).unwrap().is_none());
    }

    #[test]
    fn leaves_a_card_alone_until_it_goes_away() {
        for (card, uid) in [(Card::Ntag { pages: 45 }, "04010203040506"), (Card::St { blocks: 16 }, "D0021C0102030405")] {
            let mut fake = Fake::with(card);
            let mut reader = CardReader::new(&mut fake, &|| false, &|_, _| {}).unwrap().skipping(Some(uid.to_owned()));
            for _ in 0..10 {
                assert!(reader.poll(&[]).unwrap().is_none());
            }
            // Another card is read at once.
            reader.skip = Some("AABBCCDD".to_owned());
            assert_eq!(reader.poll(&[]).unwrap().unwrap().uid, uid);
        }
        let mut empty = Fake { card: None, ..Fake::with(Card::Phone) };
        let mut reader = CardReader::new(&mut empty, &|| false, &|_, _| {}).unwrap().skipping(Some("AABBCCDD".to_owned()));
        for left in (0..GONE_AFTER).rev() {
            assert!(reader.poll(&[]).unwrap().is_none());
            assert_eq!(reader.skip.is_some(), left > 0);
        }
    }

    #[test]
    fn stops_when_asked() {
        let mut fake = Fake::with(Card::Ntag { pages: 45 });
        let error = CardReader::new(&mut fake, &|| true, &|_, _| {}).unwrap().poll(&[]).unwrap_err();
        assert_eq!(error.code, "cancelled");
    }
}
