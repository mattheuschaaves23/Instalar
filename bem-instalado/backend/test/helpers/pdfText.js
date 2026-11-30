const { inflateSync } = require('node:zlib');

// Decode the text operators produced by PDFKit's built-in WinAnsi fonts for our fixtures.
function renderedPdfText(pdf) {
  return Array.from(pdf.toString('latin1').matchAll(/<<[^<>]*\/Filter \/FlateDecode[^<>]*>>\r?\nstream\r?\n([\s\S]*?)\r?\nendstream/g), ([, stream]) => {
    const content = inflateSync(Buffer.from(stream, 'latin1')).toString('ascii');
    return Array.from(content.matchAll(/\[([^\]]+)\]\s+TJ/g), ([, operands]) =>
      Array.from(operands.matchAll(/<([0-9a-f]+)>/gi), ([, hex]) => Buffer.from(hex, 'hex').toString('latin1')).join('')
    ).join('\n').replace(/\u00a0/g, ' ');
  }).filter(Boolean);
}

module.exports = { renderedPdfText };
