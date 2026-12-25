/** SRT512, and ST25TB512-AT that took its place: blocks 0-4 are plain memory, without OTP. */
export default {
    id: 'srt512',
    name: 'SRT512 / ST25TB512-AT',
    family: 'st25tb',
    order: 60,
    units: 17,
    userEnd: 15,
    codes: [12],
    lockBits: 16,
    reloads: false,
    flipper: '512AT',
};
