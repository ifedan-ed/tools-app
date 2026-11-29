// What a person would read out, not what the model wrote: an answer as text
// for a voice. Shared by the website's voice conversation and the phone
// app's (copied into the app by mobile/scripts/sync-shared.js), so neither
// reads "[1]", "#" or a table's pipes aloud. The logic is
// clinicalAssistant.js's own speakableText, moved here unchanged.
// Self-contained: no imports.

// Passed raw, a browser voice reads "#" and "**" aloud or stumbles over them
// — the answer is markdown and the speaker is not a renderer.
export function speakableText(markdown) {
  return String(markdown || '')
    .replace(/```[\s\S]*?```/g, ' ')             // code blocks say nothing useful
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')      // images
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')    // links keep their words
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')           // headings are just sentences
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')                // bullets
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/^\s*\|.*\|\s*$/gm, ' ')            // a table read aloud is noise
    .replace(/^\s*[-:|\s]{3,}\s*$/gm, ' ')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/~~(.*?)~~/g, '$1')
    .replace(/^\s*[-*_]{3,}\s*$/gm, ' ')          // horizontal rules
    .replace(/\[\^?\d+\]/g, ' ')                 // citation markers
    .replace(/[ \t]+/g, ' ')
    .replace(/ ([.,;:!?])/g, '$1')                // the gap a removed marker leaves
    .replace(/\n[ \t]*\n+/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}
