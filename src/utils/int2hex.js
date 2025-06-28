/**
 * Converts an integer to a hexadecimal string, padded to 2 characters
 * @param {number} i - Integer to convert
 * @returns {string} Hex string padded to 2 characters
 */
function int2hex(i) {
    return i.toString(16).padStart(2, '0').toUpperCase();
}

export default int2hex;