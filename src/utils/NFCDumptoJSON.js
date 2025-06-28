/**
 * Parses a MIFARE card dump into a structured JSON representation.
 *
 * @param {string} dump - The hexadecimal string representation of the MIFARE card dump.
 *                         Each byte is represented by two hexadecimal characters.
 *                         Whitespace is ignored and the string is case-insensitive.
 * @returns {Object|null} A JSON object representing the parsed MIFARE card dump, or `null` if the input is invalid.
 * 
 * @property {Object} manifacturer - Information about the card manufacturer.
 * @property {Uint8Array} manifacturer.uid - The Unique Identifier (UID) of the card (4, 7, or 10 bytes).
 * @property {Uint8Array} manifacturer.nuid - The Non-Unique Identifier (NUID) of the card (always 4 bytes).
 * @property {number|null} manifacturer.bcc - The Block Check Character (BCC) for error detection (1 byte).
 * @property {number|null} manifacturer.sak - The Select Acknowledge (SAK) indicating card type (1 byte).
 * @property {Uint8Array|null} manifacturer.ataq - The Answer to Request (ATQA) used during card initialization (2 bytes).
 * @property {Uint8Array} manifacturer.data - Remaining manufacturer data (variable length).
 * 
 * @property {Array<Object>} sectors - An array of parsed data for each sector.
 * @property {Array<Uint8Array>} sectors[].dataValues - An array of data blocks for the sector (excluding the sector trailer).
 * @property {Array<string>} sectors[].dataTypes - An array of data types for each block in the sector.
 * @property {Object} sectors[].sectorTrailer - The sector trailer containing authentication keys and access conditions.
 * @property {Uint8Array} sectors[].sectorTrailer.keyA - Key A used for authentication (6 bytes).
 * @property {Uint8Array} sectors[].sectorTrailer.keyB - Key B used for authentication (6 bytes).
 * @property {Uint8Array} sectors[].sectorTrailer.userdata - User data byte in the sector trailer (1 byte).
 * @property {Object} sectors[].sectorTrailer.accessConditions - Access conditions for the sector.
 * @property {Uint8Array} sectors[].sectorTrailer.accessConditions.unParsed - Raw access condition bytes (3 bytes).
 * @property {Array<string>} sectors[].sectorTrailer.accessConditions.parsed - Parsed access conditions for each block.
 * 
 * @throws {Error} If the input dump is not a string or does not match the expected structure of a MIFARE card.
 */
function DumpToJson(dump, type) {    
    // Ensure the input is a string; if not, return null.
    // This is a basic validation to ensure the function is called with the correct input type.
    if (typeof dump !== 'string' || typeof type !== 'string') return null;

    // Parse the dump based on the specified type.
    switch (type) {
        case 'Classic':
            return parseHexDump_1k4k(dump);
        case 'Ultralight':
            return parseHexDump_ultralight(dump);
        default:
            throw new Error(`Unsupported dump type: ${type}`);
    }

}

function parseHexDump_1k4k(dump) {
    // Constants defining the structure of the MIFARE dump.
    const BLOCK_SIZE = 16; // Each block within a sector contains 16 bytes of data.

    const BYTES_1K = 1024; // Size of a MIFARE Classic 1K card in bytes.
    const BYTES_4K = 4096; // Size of a MIFARE Classic 4K card in bytes.

    // Remove all whitespace from the input dump and convert it to uppercase.
    const HexString = dump.replace(/\s/g, '').toUpperCase();
    
    // Determine card type based on the length of the hex string
    let cardType;
    let sectorStructure = [];
    
    if (HexString.length === BYTES_1K * 2) { // 1K card (1024 bytes = 2048 hex chars)
        cardType = IDDump(dump); // MIFARE Classic 1K (MF1S50YYX)

        const SECTOR_COUNT = 16; // A standard MIFARE card has 16 sectors.
        const BLOCK_COUNT = 4; // Each sector contains 4 blocks.

        for (let i = 0; i < SECTOR_COUNT; i++) {
            sectorStructure.push(BLOCK_COUNT);
        }
    } else if (HexString.length === BYTES_4K * 2) { // 4K card (4096 bytes = 8192 hex chars)
        cardType = IDDump(dump); // MIFARE Classic 4K (MF1S70YYX)

        const SECTOR_COUNT = [ 32, 8 ]; // A standard MIFARE Classic 4K card has 32 sectors with 4 blocks each and 8 sectors with 16 blocks each.
        const BLOCK_COUNT = [ 4, 16 ]; // First 32 sectors have 4 blocks each, last 8 sectors have 16 blocks each.

        // First 32 sectors with 4 blocks each
        for (let i = 0; i < SECTOR_COUNT[0]; i++) {
            sectorStructure.push(BLOCK_COUNT[0]);
        }
        // Last 8 sectors with 16 blocks each
        for (let i = 0; i < SECTOR_COUNT[1]; i++) {
            sectorStructure.push(BLOCK_COUNT[1]);
        }
    } else {
        throw new Error(`E1 | Card is not the expected type. Expected: MIFARE Classic 1K or 4K, got ${HexString.length/2} bytes.`);
    }

    // Initialize the JSON structure to store the parsed dump.
    const FileJSON = {
        type: cardType,
        manifacturer: {
            uid: new Uint8Array(10), // Unique Identifier (UID) of the card. Can be 4, 7, or 10 bytes.
            nuid: new Uint8Array(4), // Non-Unique Identifier (NUID) of the card (always 4 bytes).
            bcc: null, // Block Check Character (BCC), used for error detection (1 byte).
            sak: null, // Select Acknowledge (SAK), indicates card type (1 byte).
            ataq: null, // Answer to Request (ATQA), used during card initialization (2 bytes).
            data: new Uint8Array(0) // Remaining manufacturer data (variable length).
        },
        sectors: [], // Array to store parsed data for each sector.
    };

    // Split the dump into blocks, each containing BLOCK_SIZE * 2 hex characters.
    const Blocks = HexString.match(new RegExp(`.{1,${BLOCK_SIZE * 2}}`, 'g')) || [];

    // Process each sector
    let blockIndex = 0;
    for (let sectorIndex = 0; sectorIndex < sectorStructure.length; sectorIndex++) {
        const blockCount = sectorStructure[sectorIndex];
        
        // Initialize the structure to store data for the current sector.
        const Sector = {
            dataValues: [], // Array to store data for each block in the sector.
            dataTypes: [], // Array to store data types for each block in the sector.
            sectorTrailer: {
                keyA: new Uint8Array(6), // Key A, used for authentication (6 bytes).
                keyB: new Uint8Array(6), // Key B, used for authentication (6 bytes).
                userdata: new Uint8Array(1), // User data byte in the sector trailer (1 byte).
                accessConditions: {
                    unParsed: new Uint8Array(3), // Raw access condition bytes (3 bytes).
                    parsed: [] // Parsed access conditions for each block in the sector.
                }
            }
        };

        // Process each block in the sector
        for (let j = 0; j < blockCount; j++) {
            const block = Blocks[blockIndex++];
            
            // If this is the last block in the sector, it is the sector trailer.
            if (j === blockCount - 1) {
                // Extract the components of the sector trailer.
                const SectorTrailer = block.match(/^([A-F0-9]{12})([A-F0-9]{6})([A-F0-9]{2})([A-F0-9]{12})$/).slice(1);

                // Parse and store Key A as a Uint8Array.
                Sector.sectorTrailer.keyA = new Uint8Array(SectorTrailer[0].match(/.{1,2}/g).map(byte => parseInt(byte, 16)));

                // Parse and store Key B as a Uint8Array.
                Sector.sectorTrailer.keyB = new Uint8Array(SectorTrailer[3].match(/.{1,2}/g).map(byte => parseInt(byte, 16)));

                // Parse and store User Data as a Uint8Array.
                Sector.sectorTrailer.userdata = new Uint8Array(SectorTrailer[2].match(/.{1,2}/g).map(byte => parseInt(byte, 16)));

                // Parse and store Access Conditions as a Uint8Array.
                Sector.sectorTrailer.accessConditions.unParsed = new Uint8Array(SectorTrailer[1].match(/.{1,2}/g).map(byte => parseInt(byte, 16)));

                // Convert Access Conditions bytes to binary strings for easier parsing.
                const AccessConditions = SectorTrailer[1].match(/.{1,2}/g).map(hex2bin);

                // Parse the access conditions for each block in the sector.
                for (let k = blockCount - 1; k >= 0; k--) {
                    // Extract the access condition bits for the current block:
                    const C1 = AccessConditions[1].charAt(k); // C1 is the k-th bit of the second byte.
                    const C2 = AccessConditions[0].charAt(k) ^ 1; // C2 is the k-th bit of the first byte, flipped (XOR with 1).
                    const C3 = AccessConditions[2].charAt(k); // C3 is the k-th bit of the third byte.

                    // Combine the bits into a string and store them in the parsed access conditions.
                    Sector.sectorTrailer.accessConditions.parsed.push([C1, C2, C3].join(''));
                }
            } else if (sectorIndex === 0 && j === 0) {
                // Manufacturer data is stored in the first block of the first sector.
                const ManifacturerData = block.match(/.{1,2}/g).map(byte => parseInt(byte, 16));

                const is4bytes = (ManifacturerData[5] == 0x08 || ManifacturerData[5] == 0x88) && ManifacturerData[6] == 0x04 && ManifacturerData[7] == 0x00;
                const is7bytes = (ManifacturerData[7] == 0x18 || ManifacturerData[7] == 0x98) && ManifacturerData[8] == 0x44 && ManifacturerData[9] == 0x00;

                const SAK = is4bytes ? ManifacturerData[5] : is7bytes ? ManifacturerData[7] : null;
                const ATQA = is4bytes ? ManifacturerData.slice(6, 8) : is7bytes ? ManifacturerData.slice(8, 10) : null;

                const uidSize = guessUidSize(SAK, ATQA);

                // Parse and store the UID as a Uint8Array.
                FileJSON.manifacturer.uid = new Uint8Array(ManifacturerData.slice(0, uidSize));

                // Parse and store the NUID as a Uint8Array.
                FileJSON.manifacturer.nuid = new Uint8Array(ManifacturerData.slice(0, 4));

                // Parse and store the BCC as a number.
                FileJSON.manifacturer.bcc = uidSize == 4 ? new Uint8Array([ManifacturerData[4]]) : null;

                // Parse and store the SAK as a number.
                FileJSON.manifacturer.sak = new Uint8Array([SAK]);

                // Parse and store the ATQA as a Uint8Array.
                FileJSON.manifacturer.ataq = new Uint8Array(ATQA);

                // Parse and store the remaining manufacturer data as a Uint8Array.
                const dataStart = uidSize + (FileJSON.manifacturer.bcc ? 1 : 0) + (SAK ? 1 : 0) + (ATQA ? 2 : 0);
                FileJSON.manifacturer.data = new Uint8Array(ManifacturerData.slice(dataStart));
            } else {
                // Check if the block is a Read/Write block or a Value block
                const ValueBlock = block.match(/^([A-F0-9]{8})([A-F0-9]{8})([A-F0-9]{8})([A-F0-9]{2})([A-F0-9]{2})([A-F0-9]{2})([A-F0-9]{2})$/).slice(1);

                // Invert the value data (Group 1) to check if it matches the inverted value data.
                ValueBlock[1] = ValueBlock[1]
                    .match(/.{1,2}/g)
                    .map(hex2bin)
                    .map(byte => parseInt(byte, 2) ^ 0xFF)
                    .map(byte => byte.toString(16).padStart(2, '0'))
                    .join('')
                    .toUpperCase();

                // Flip the address bytes (Groups 4 and 6) to check if they match the inverted address bytes.
                ValueBlock[4] = (parseInt(ValueBlock[4], 16) ^ 0xFF).toString(16).padStart(2, '0').toUpperCase();
                ValueBlock[6] = (parseInt(ValueBlock[6], 16) ^ 0xFF).toString(16).padStart(2, '0').toUpperCase();

                // Check if the block matches the value block format
                const IsValueBlock = ValueBlock[0] === ValueBlock[1] && ValueBlock[1] === ValueBlock[2] &&
                                     ValueBlock[3] === ValueBlock[4] && ValueBlock[4] === ValueBlock[5] && ValueBlock[5] === ValueBlock[6];

                // If the block matches the value block format, classify it as a "Value" block (type "V").
                // Otherwise, classify it as a "Data" block (type "D").
                Sector.dataTypes.push(IsValueBlock ? "V" : "D");

                // Parse the block data into a Uint8Array for storage.
                Sector.dataValues.push(new Uint8Array(block.match(/.{1,2}/g).map(byte => parseInt(byte, 16))));
            }
        }

        // Add the parsed sector to the FileJSON structure.
        FileJSON.sectors.push(Sector);
    }

    console.log(FileJSON);
    

    // Return the fully parsed JSON representation of the dump.
    return FileJSON;
}

function parseHexDump_ultralight(dump) {

    // Remove all whitespace from the input dump and convert it to uppercase.
    // This ensures the input is in a consistent format for parsing.
    const HexString = dump.replaceAll('--', '00').replace(/\s/g, '').toUpperCase();

    const BLOCK_SIZE = 4; // Each block in an Ultralight card contains 4 bytes.
    const PAGE_COUNT =  HexString.length / (BLOCK_SIZE * 2); // A standard Ultralight card has 16 pages (0-15).


    // Initialize the JSON structure to store the parsed dump.
    const FileJSON = {
        type: IDDump(dump), // Determine the card type based on the dump.
        manifacturer: {
            uid: new Uint8Array(7), // Unique Identifier (UID) of the card (always 7 bytes for Ultralight).
            bcc: new Uint8Array(2), // Block Check Character (BCC), used for error detection (2 bytes).
            int: new Uint8Array(1)  // Internal byte (1 byte).
        },
        pages: [] // Array to store parsed data for each page.
    };
    
    // Check if the card type is supported
    if (FileJSON.type === null) throw new Error("E1 | Card is not the expected type. Expected: Ultralight.");

    // Split the dump into pages, each containing BLOCK_SIZE * 2 hex characters.
    // Each byte is represented by 2 hex characters, so we multiply by 2.
    const Pages = HexString.match(new RegExp(`.{1,${BLOCK_SIZE * 2}}`, 'g')) || [];

    Pages.forEach((page, i) => {

        const Page = {
            data: new Uint8Array(BLOCK_SIZE), // Data for the current page (4 bytes).
            state: null // *:locked & blocked, x:locked, +:blocked, .:un(b)locked, ?:unknown r:readable (write-protected), p:password protected, -:write-only P:password protected write-only
        }
    });
}

/**
 * Converts a hexadecimal string to an 8-bit binary string.
 *
 * @param {string} hex - The hexadecimal string to convert.
 * @returns {string} The binary string representation of the input, padded to 8 bits.
 *
 * @see https://stackoverflow.com/a/45054052 - Credit to the original author.
 */
function hex2bin(hex) {
    return (parseInt(hex, 16).toString(2)).padStart(8, '0');
}

/**
 * Guesses the UID size based on SAK and ATQA values.
 *
 * @param {number|null} sak - The Select Acknowledge (SAK) value.
 * @param {Uint8Array|null} atqa - The Answer to Request (ATQA) value.
 * @returns {number|string} The guessed UID size (4, 7, or 10 bytes) or "unknown" if it cannot be determined.
 */
function guessUidSize(sak, atqa) {
    // First, check SAK value.
    if (sak === 0x08) {
        return 4; // Likely a 4-byte UID.
    } else if (sak === 0x18) {
        return 7; // Likely a 7-byte UID.
    } else {
        // SAK is ambiguous; use ATQA to help decide.
        // Assume atqa is a 2-byte array, and we use the LSByte (atqa[0]).
        // Extract bits 5-7 from the LSByte (bits are numbered 1-8 with bit1 as LSB).
        // For clarity, shift right by 4 to bring bits 5-7 to the lower bits and mask with 0x07.
        const uidIndicator = (atqa[0] >> 4) & 0x07;

        // Define expected patterns (these patterns are based on ISO/IEC 14443-3):
        const SINGLE_SIZE_PATTERN = 0b000; // (example: 4-byte UID).
        const DOUBLE_SIZE_PATTERN = 0b001; // (example: 7-byte UID).
        const TRIPLE_SIZE_PATTERN = 0b010; // (example: 10-byte UID).

        if (uidIndicator === SINGLE_SIZE_PATTERN) {
            return 4;
        } else if (uidIndicator === DOUBLE_SIZE_PATTERN) {
            return 7;
        } else if (uidIndicator === TRIPLE_SIZE_PATTERN) {
            return 10;
        } else {
            // Pattern does not match any known UID size indication.
            return "unknown";
        }
    }
}

/**
 * Identifies the type and model of a MIFARE NFC card based on its hexadecimal dump.
 * 
 * @param {string} dump - The hexadecimal dump of the NFC card.
 * @returns {Array<string>|null} Returns a two-element array containing the card type 
 * and model (e.g., ["Classic", "MF1S50"] or ["Ultralight", "MF0UL11"]), or null if 
 * the input is not a string or if the card type cannot be identified.
 * 
 * @example
 * // For a MIFARE Classic 1K card
 * const cardInfo = IDDump("04 5F FF 4A 12 34 56...");
 * // Returns ["Classic", "MF1S50"]
 * 
 * @description
 * Supported card types:
 * - MIFARE Classic 1K (MF1S50): 1024 bytes
 * - MIFARE Classic 4K (MF1S70): 4096 bytes
 * - Ultralight EV1 (MF0UL11): 19 pages
 * - Ultralight EV1 (MF0UL21): 40 pages
 * - Ultralight C (MF0ICU2): 47 pages
 * - Ultralight AES (MF0AES(H)20): 59 pages
 */
function IDDump(dump) {
    if (typeof dump !== 'string') return null;

    // Normalize dump string by replacing missing data and removing whitespace
    const HexString = dump.replaceAll('--', '00').replace(/\s/g, '').toUpperCase();

    // Define card size constants
    const ULTRALIGHT_BLOCK_SIZE = 4; // 4 bytes per page for Ultralight cards
    const BYTES_1K = 1024; // 1K Classic card size
    const BYTES_4K = 4096; // 4K Classic card size

    // Identify Classic cards based on exact byte count
    if (HexString.length === BYTES_1K * 2) {
        return ["Classic", "MF1S50"]; // MIFARE Classic 1K
    } else if (HexString.length === BYTES_4K * 2) {
        return ["Classic", "MF1S70"]; // MIFARE Classic 4K
    } else {
        // For Ultralight cards, identify type based on page count
        const PAGE_COUNT = HexString.length / (ULTRALIGHT_BLOCK_SIZE * 2);
        
        switch (PAGE_COUNT) {
            case 19: return ["Ultralight", "MF0UL11"];  // Ultralight EV1 (20 pages)
            case 40: return ["Ultralight", "MF0UL21"];  // Ultralight EV1 (40 pages)
            case 47: return ["Ultralight", "MF0ICU2"];  // Ultralight C (48 pages)
            case 59: return ["Ultralight", "MF0AES(H)20"];  // Ultralight AES (60 pages)
            default: return null;  // Unknown card type
        }
    }
}

/**
 * 
 * Mifare 1K/4K Memory structure:
 * 
 *  0     1     2     3     4     5     6     7     8     9     10     11     12     13     14     15
 *  |-----------------------------------------Sector 0-----------------------------------------------|
 *  |            UID           | BCC | SAK | ATAQ |                Manifacturer  DATA                |
 *  |                                           DATA                                                 |
 *  |                                           DATA                                                 |
 *  |              KEY A             |       AC       |  USR  |               KEY B                  |
 *  |--------------------------------------Sector 1-15/31--------------------------------------------|
 *  |                                           DATA                                                 |
 *  |                                           DATA                                                 |
 *  |                                           DATA                                                 |
 *  |              KEY A             |       AC       |  USR  |               KEY B                  |
 *  |---------------------------------------Sector 32-39---------------------------------------------|
 *  |                                           DATA                                                 |
 *  |                                           DATA                                                 |
 *  |                                           DATA                                                 |
 *  |                                           DATA                                                 |
 *  |                                           DATA                                                 |
 *  |                                           DATA                                                 |
 *  |                                           DATA                                                 |
 *  |                                           DATA                                                 |
 *  |                                           DATA                                                 |
 *  |                                           DATA                                                 |
 *  |                                           DATA                                                 |
 *  |                                           DATA                                                 |
 *  |                                           DATA                                                 |
 *  |                                           DATA                                                 |
 *  |              KEY A             |       AC       |  USR  |               KEY B                  |
 * 
 * 
 * Mifare Ultralight EV1 Memory structure:
 *    0     1     2     3
 * |-------Page 0-3--------|
 * |  SERIAL NUMBER  | CHK |
 * |     SERIAL NUMBER     |
 * | CHK | INT |LOCK BYTES |
 * | OTP | OTP | OTP | OTP |
 * |------Page 4-15/35-----|
 * |      DATA BLOCKS      |
 * |----Page 16/36-19/40---|
 * |   LOCK BYTES   | RFUI |
 * |         CONFIG        |
 * |         CONFIG        |
 * |    PACK   |   RFUI    |
 * 
 */
function JSONtoHexString(json) {
    if (typeof json !== 'object' || json === null) {
        throw new Error("Invalid JSON input");
    }

    let hexString = '';

    const type = json.type;
    
    if (type === 'MF1S50' || type === 'MF1S70') {
        // MIFARE Classic 1K/4K

        // Add UID, BCC, SAK, ATQA
        hexString += Array.from(json.manifacturer.uid)
            .map(byte => byte.toString(16).padStart(2, '0').toUpperCase())
            .join('');
        if (json.manifacturer.bcc !== null) hexString += json.manifacturer.bcc[0].toString(16).padStart(2, '0').toUpperCase();
        if (json.manifacturer.sak !== null) hexString += json.manifacturer.sak[0].toString(16).padStart(2, '0').toUpperCase();
        if (json.manifacturer.ataq !== null) hexString += Array.from(json.manifacturer.ataq).map(byte => byte.toString(16).padStart(2, '0').toUpperCase()).join('');

        // Add manufacturer data
        hexString += Array.from(json.manifacturer.data)
            .map(byte => byte.toString(16).padStart(2, '0').toUpperCase())
            .join('');

        // Process each sector
        json.sectors.forEach(sector => {
            // Add data blocks
            sector.dataValues.forEach(block => {
                hexString += Array.from(block)
                    .map(byte => byte.toString(16).padStart(2, '0').toUpperCase())
                    .join('');
            });

            // Add sector trailer: Key A, Access Conditions, User Data, Key B
            const trailer = sector.sectorTrailer;
            hexString += Array.from(trailer.keyA)
                .map(byte => byte.toString(16).padStart(2, '0').toUpperCase())
                .join('');
            hexString += Array.from(trailer.accessConditions.unParsed)
                .map(byte => byte.toString(16).padStart(2, '0').toUpperCase())
                .join('');
            hexString += Array.from(trailer.userdata)
                .map(byte => byte.toString(16).padStart(2, '0').toUpperCase())
                .join('');
            hexString += Array.from(trailer.keyB)
                .map(byte => byte.toString(16).padStart(2, '0').toUpperCase())
                .join('');
        })

        return hexString;

    }


}


export { DumpToJson, IDDump, JSONtoHexString };