import { parseTemplate } from './templates';

/**
 * Templates for tags whose layout is public, recognized on opening. Layouts come from the pages in `source`, most
 * of them the result of other people's reverse engineering; the descriptions are our own. Encrypted parts are only
 * marked as such.
 */

const at = (block, offset, length, name, type, extra) => ({ block, offset, length, name, type, ...extra });
/** Fields of a tag with 4-byte pages, by their distance from the start of the memory. */
const page = (start, length, name, type, extra) => at(start >> 2, start & 3, length, name, type, extra);
/** Fields of a Classic, by the same distance. */
const block = (start, length, name, type, extra) => at(start >> 4, start & 15, length, name, type, extra);

const CELSIUS = { unit: '°C' };

const amiibo = {
    name: 'Nintendo amiibo', family: 'ultralight', source: 'https://www.3dbrew.org/wiki/Amiibo',
    match: [{ block: 2, offset: 2, hex: '0FE0F110FFEE' }, { block: 22, offset: 3, hex: '02' }, { block: 130, offset: 0, hex: '01000F' }],
    fields: [
        page(16, 1, 'magic', 'hex'), page(17, 2, 'write_counter', 'u16be', { comment: 'byte order not documented' }), page(19, 1, 'figure_version', 'u8'),
        page(20, 32, 'encrypted_settings', 'hex', { comment: 'encrypted' }), page(52, 32, 'tag_hmac', 'hex'),
        page(84, 2, 'game_series', 'x16be', { bits: [0, 10] }), page(85, 1, 'character', 'u8', { bits: [2, 6] }), page(86, 1, 'variant', 'u8'),
        page(87, 1, 'figure_type', 'u8', { values: { 0: 'figure', 1: 'card', 2: 'yarn' } }), page(88, 2, 'model_number', 'u16be'), page(90, 1, 'amiibo_series', 'u8'), page(91, 1, 'format_version', 'u8'),
        page(92, 4, 'unknown_plain', 'hex'), page(96, 32, 'key_salt', 'hex', { comment: 'plain; meaning not certain' }), page(128, 32, 'data_hmac', 'hex'), page(160, 360, 'encrypted_data', 'hex', { comment: 'encrypted: nickname, owner and game data' }),
    ],
};

const bambu = {
    name: 'Bambu Lab filament', family: 'classic', source: 'https://github.com/Bambu-Research-Group/RFID-Tag-Guide',
    match: [{ block: 1, offset: 8, hex: '4746' }, { block: 3, offset: 6, hex: '87878769' }, { block: 7, offset: 6, hex: '87878769' }],
    fields: [
        block(16, 8, 'variant_id', 'text'), block(24, 8, 'material_id', 'text'), block(32, 16, 'filament_type', 'text'), block(64, 16, 'filament_name', 'text'),
        block(80, 4, 'color_rgba', 'hex'), block(84, 2, 'spool_weight', 'u16le', { unit: 'g' }), block(88, 4, 'diameter', 'f32le', { unit: 'mm' }),
        block(96, 2, 'drying_temp', 'u16le', CELSIUS), block(98, 2, 'drying_time', 'u16le', { unit: 'h' }), block(100, 2, 'bed_temp_type', 'u16le'), block(102, 2, 'bed_temp', 'u16le', CELSIUS),
        block(104, 2, 'hotend_max', 'u16le', CELSIUS), block(106, 2, 'hotend_min', 'u16le', CELSIUS), block(128, 12, 'x_cam_info', 'hex'), block(140, 4, 'nozzle_diameter', 'f32le', { unit: 'mm', comment: 'meaning not certain' }),
        block(144, 16, 'tray_uid', 'hex'), block(164, 2, 'spool_width', 'u16le', { scale: 100, unit: 'mm' }), block(192, 16, 'production_date', 'text'), block(208, 16, 'short_date', 'text', { comment: 'meaning not certain' }),
        block(228, 2, 'length', 'u16le', { unit: 'm', comment: 'meaning not certain' }), block(256, 2, 'color_format', 'u16le'), block(258, 2, 'color_count', 'u16le'), block(260, 4, 'second_color_abgr', 'hex'),
        ...[10, 11, 12, 13, 14, 15].map((sector) => block(sector * 64, 48, `signature_${sector}`, 'hex', { comment: 'part of an RSA-2048 signature' })),
    ],
};

const anycubic = [['v1', '7B006400'], ['v2', '7B006500']].map(([version, hex]) => ({
    name: `Anycubic ACE filament ${version}`, family: 'ultralight', source: 'https://github.com/Molodos/anycubic-nfc-filament', match: [{ block: 4, offset: 0, hex }],
    fields: [
        page(16, 4, 'magic', 'hex'), page(20, 20, 'sku', 'text'), page(40, 20, 'manufacturer', 'text'), page(60, 20, 'filament_type', 'text'), page(80, 4, 'color_abgr', 'hex'),
        ...[1, 2, 3].flatMap((range, i) => [[92, 'speed', 'mm/s'], [96, 'nozzle', '°C']].flatMap(([start, name, unit]) => ['min', 'max'].map((end, j) => page(start + i * 8 + j * 2, 2, `${name}_${range}_${end}`, 'u16le', { unit })))),
        page(116, 2, 'bed_min', 'u16le', CELSIUS), page(118, 2, 'bed_max', 'u16le', CELSIUS), page(120, 2, 'diameter', 'u16le', { scale: 100, unit: 'mm' }), page(122, 2, 'length', 'u16le', { unit: 'm' }), page(124, 2, 'weight', 'u16le', { unit: 'g' }),
    ],
}));

const tigertag = [['TigerTag', '5BF59264'], ['TigerTag+', 'BC0FCB97'], ['TigerTag Init', '6C41A2E1']].map(([name, hex]) => ({
    name, family: 'ultralight', source: 'https://github.com/TigerTag-Project/TigerTag-RFID-Guide', match: [{ block: 4, offset: 0, hex }, { block: 7, offset: 0, hex: '8E' }],
    fields: [
        page(16, 4, 'magic', 'hex'), page(20, 4, 'product_id', 'u32be', { values: { 4294967295: 'none' } }), page(24, 2, 'material_id', 'x16be'), page(26, 1, 'aspect_1', 'u8'), page(27, 1, 'aspect_2', 'u8'),
        page(28, 1, 'tag_type', 'u8', { values: { 142: 'filament', 173: 'resin' } }), page(29, 1, 'diameter', 'u8', { values: { 56: '1.75 mm', 221: '2.85 mm' } }), page(30, 2, 'brand_id', 'u16be'), page(32, 4, 'color_rgba', 'hex'),
        page(36, 3, 'quantity', 'u24be'), page(39, 1, 'quantity_unit', 'u8', { values: { 21: 'g', 35: 'kg', 48: 'ml', 79: 'L', 62: 'cl' } }), page(40, 2, 'nozzle_min', 'u16be', CELSIUS), page(42, 2, 'nozzle_max', 'u16be', CELSIUS),
        page(44, 1, 'drying_temp', 'u8', CELSIUS), page(45, 1, 'drying_time', 'u8', { unit: 'h' }), page(46, 1, 'bed_min', 'u8', CELSIUS), page(47, 1, 'bed_max', 'u8', CELSIUS), page(48, 4, 'created', 'u32be', { unit: 's', comment: 'seconds since 2000-01-01' }),
        page(52, 3, 'color_2_rgb', 'hex'), page(55, 1, 'tag_index', 'u8', { bits: [0, 4] }), page(55, 1, 'tag_count', 'u8', { bits: [4, 4] }), page(56, 3, 'color_3_rgb', 'hex'), page(60, 2, 'transmission_distance', 'u16be', { scale: 10 }),
        page(64, 28, 'message', 'text'), page(92, 3, 'remaining', 'u24be'), page(96, 64, 'signature', 'hex', { comment: 'ECDSA, optional' }),
    ],
}));

const lego = {
    name: 'LEGO Dimensions vehicle', family: 'ultralight', source: 'https://github.com/Ellerbach/LegoDimensions',
    match: [{ block: 4, offset: 0, hex: '0103A00C340313D1010F5402656E' }, { block: 38, offset: 0, hex: '00010000' }],
    fields: [page(104, 12, 'text_copy', 'text'), page(144, 2, 'vehicle_id', 'u16le'), page(152, 4, 'vehicle_flag', 'hex')],
};

/** Two copies of the same record: the ticket alternates between them. */
const compassRecord = (start, name) => [
    page(start, 1, `${name}_type`, 'u8', { bits: [0, 5], lsb: true }), page(start, 2, `${name}_minutes`, 'u16le', { bits: [5, 11], lsb: true, unit: 'min', comment: 'since midnight' }), page(start + 2, 1, `${name}_days_before`, 'u8', { comment: 'days before the base date' }), page(start + 3, 1, `${name}_zone`, 'u8', { comment: 'meaning not certain' }),
    page(start + 4, 1, `${name}_sequence`, 'u8', { bits: [0, 7], lsb: true }), page(start + 4, 3, `${name}_stored_value`, 'u24le', { bits: [7, 11], lsb: true, scale: 100, unit: '$' }), page(start + 7, 1, `${name}_since_first`, 'u8', { unit: 'min' }), page(start + 8, 1, `${name}_expiry`, 'u8', { comment: 'meaning not certain' }),
    page(start + 9, 2, `${name}_location`, 'u16le'), page(start + 11, 1, `${name}_line`, 'u8'), page(start + 12, 2, `${name}_machine`, 'x16be'), page(start + 14, 2, `${name}_mac`, 'hex'),
];
const compass = [['adult', '0A0400'], ['concession', '0A0800']].map(([kind, hex]) => ({
    name: `Compass ticket (Vancouver), ${kind}`, family: 'ultralight', source: 'http://www.lenrek.net/experiments/compass-tickets/',
    match: [{ block: 4, offset: 0, hex }, { block: 5, offset: 1, hex: '01' }, { block: 5, offset: 3, hex: '00000000' }],
    fields: [
        page(16, 1, 'magic', 'hex'), page(17, 1, 'fare', 'u8', { values: { 4: 'adult', 8: 'concession' } }), page(19, 1, 'base_day', 'u8', { bits: [0, 5], lsb: true }), page(19, 2, 'base_month', 'u16le', { bits: [5, 4], lsb: true }), page(20, 1, 'base_year', 'u8', { bits: [1, 7], lsb: true, comment: 'since 2000' }),
        page(22, 1, 'product', 'u8', { bits: [1, 7], values: { 1: 'day pass', 2: '1 zone', 3: '2 zones', 4: '3 zones' } }), page(28, 2, 'issuer_machine', 'x16le'), page(30, 2, 'ticket_mac', 'hex'), ...compassRecord(32, 'trip_a'), ...compassRecord(48, 'trip_b'),
    ],
}));

/** Checked like any template from a file, so that a typing error here cannot go unnoticed. */
export const LIBRARY = [amiibo, bambu, ...anycubic, ...tigertag, lego, ...compass].map(({ source, ...template }) => ({ ...parseTemplate(JSON.stringify({ kind: 'mifarelab-template', version: 1, ...template })), source }));
