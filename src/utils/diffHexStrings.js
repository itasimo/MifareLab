import CryptoJS from 'crypto-js';

function diffHexStrings(hexStrings) {
    // Split into 2-character bytes
    const bytesArrays = hexStrings.map(s => {
        const bytes = [];
        for (let i = 0; i < s.length; i += 2) {
            bytes.push(s.substring(i, i + 2));
        }
        return bytes;
    });

    const maxLength = Math.max(...bytesArrays.map(arr => arr.length));
    const initialDiffs = [];

    // Find diffs per byte position
    for (let byteIndex = 0; byteIndex < maxLength; byteIndex++) {
        const bytes = bytesArrays.map(arr => 
            byteIndex < arr.length ? arr[byteIndex] : undefined
        );

        // Group indices by byte value
        const groupsMap = new Map();
        bytes.forEach((byte, idx) => {
            const key = byte ?? 'UNDEFINED';
            groupsMap.set(key, [...(groupsMap.get(key) || []), idx]);
        });

        // Skip identical bytes
        if (groupsMap.size === 1) continue;

        // Format groups and sort
        const groups = Array.from(groupsMap.values())
            .sort((a, b) => a[0] - b[0])
            .map(group => group.length === 1 ? group[0] : group);

        initialDiffs.push({
            position: byteIndex,
            hash: CryptoJS.SHA256(JSON.stringify(groups) + Date.now() + Math.random()).toString(),
            diff: groups
        });
    }

    return mergeConsecutiveDiffs(initialDiffs);
}

function mergeConsecutiveDiffs(diffs) {
    if (diffs.length === 0) return [];
    
    const merged = [];
    let current = {
        start: diffs[0].position,
        end: diffs[0].position,
        diff: diffs[0].diff
    };

    for (let i = 1; i < diffs.length; i++) {
        const next = diffs[i];
        // Check if consecutive and same diff pattern
        if (next.position === current.end + 1 && 
            JSON.stringify(next.diff) === JSON.stringify(current.diff)) {
            current.end = next.position;
        } else {
            // Finalize current range
            merged.push({
                position: current.start === current.end 
                    ? current.start 
                    : [current.start, current.end],
                diff: current.diff
            });
            // Start new range
            current = {
                start: next.position,
                end: next.position,
                diff: next.diff
            };
        }
    }

    // Push final range
    merged.push({
        position: current.start === current.end 
            ? current.start 
            : [current.start, current.end],
        diff: current.diff
    });

    return merged;
}

// Export the function for use in other modules
export default diffHexStrings;