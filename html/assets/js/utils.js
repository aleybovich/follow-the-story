// Shared utility functions

/**
 * Parse text into sentence chunks based on sentence endings (. ? !)
 * @param {string} text - The text to parse
 * @returns {string[]} Array of trimmed sentence chunks
 */
function parseChunks(text) {
    const regex = /[^.?!]+[.?!]?/g;
    const matches = text.match(regex);
    return matches ? matches.map(c => c.trim()).filter(c => c.length > 0) : [];
}
