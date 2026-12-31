export const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;
const mediaTypes = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  txt: 'text/plain',
  md: 'text/markdown'
};

// validates and trims document details
export function documentMetadata(input = {}) {
  const result = {};
  for (const [key, max] of Object.entries({ title: 160, subject: 100, grade: 60, description: 1000 })) {
    const value = input[key] ?? '';
    if (typeof value !== 'string' || value.trim().length > max || (key !== 'description' && !value.trim())) {
      throw new Error(key + (key === 'description' ? ' must be at most ' : ' is required and must be at most ') + max + ' characters.');
    }
    result[key] = value.trim();
  }
  return result;
}

// checks that a file exists, its extension is PDF, DOCX, TXT or Markdown file. its not empty and its file size is at most 50 MB.
export function validateDocumentFile(file) {
  if (!file || typeof file.originalname !== 'string' || !Buffer.isBuffer(file.buffer)) {
    throw new Error('A file is required.');
  }
  const fileName = file.originalname.split(/[\\/]/).pop().trim();
  const extension = fileName.includes('.') ? fileName.split('.').pop().toLowerCase() : '';
  if (!fileName || fileName.length > 240 || !Object.hasOwn(mediaTypes, extension)) {
    throw new Error('Choose a PDF, DOCX, TXT or Markdown file.');
  }
  const content = file.buffer;
  if (!content.length) throw new Error('File is empty.');
  if (content.length > MAX_DOCUMENT_BYTES) throw new Error('File exceeds 50 MB.');
  return { fileName, mediaType: mediaTypes[extension], sizeBytes: content.length, content };
}
