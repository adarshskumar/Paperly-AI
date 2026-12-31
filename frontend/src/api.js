// Send a JSON request to the API and return the response or report an error.
export async function apiRequest(path, options = {}) {
  const response = await fetch('/api' + path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers }
  });
  const data = response.status === 204 ? {} : await response.json();
  if (!response.ok) throw new Error(data.message || 'The server could not complete the request.');
  return data;
}

// Create a draft when no ID exists or update the existing draft.
export function saveDraft(assessment, id) {
  return apiRequest('/assessments' + (id ? '/' + id : ''), {
    method: id ? 'PUT' : 'POST',
    body: JSON.stringify(assessment)
  });
}

// Request background generation, including the current paper revision when replacing it.
export function generatePaper(id, replacePaperId, replaceRevision) {
  return apiRequest('/assessments/' + id + '/generate', {
    method: 'POST',
    body: JSON.stringify({ replacePaperId, replaceRevision })
  });
}

// Submit edited questions with the paper revision to detect conflicting changes.
export function savePaperEdits(assessmentId, paperId, revision, questions) {
  return apiRequest('/assessments/' + assessmentId + '/paper', {
    method: 'PUT',
    body: JSON.stringify({ paperId, revision, questions })
  });
}

// Fetch a binary PDF for the exact saved paper revision.
export async function fetchPaperPdf(assessmentId, paperId, revision, version, signal) {
  const query = new URLSearchParams({ paperId, revision: String(revision), version });
  const response = await fetch('/api/assessments/' + assessmentId + '/paper/export?' + query, { signal });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(response.status === 409
      ? 'This paper changed. Reopen the assessment before exporting.'
      : data.message || 'Could not download the PDF.');
  }
  if (!response.headers.get('content-type')?.includes('application/pdf')) {
    throw new Error('The server did not return a PDF.');
  }
  const filename = response.headers.get('content-disposition')?.match(/filename="([a-zA-Z0-9-]+\.pdf)"/i)?.[1]
    || `${version}-paper.pdf`;
  return { blob: await response.blob(), filename };
}

// Start the browser download and release its temporary URL.
export function savePdf(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Fetch the current status of a generation job.
export function getGenerationJob(id) {
  return apiRequest('/generation-jobs/' + id);
}

// Find the latest generation job when reopening an assessment.
export function getLatestGeneration(assessmentId) {
  return apiRequest('/assessments/' + assessmentId + '/generation-jobs/latest');
}

export function generateRubrics(assessmentId, paperId, revision) {
  return apiRequest('/assessments/' + assessmentId + '/rubrics/generate', {
    method: 'POST', body: JSON.stringify({ paperId, revision })
  });
}

export function saveRubrics(assessmentId, paperId, revision, rubrics, approve) {
  return apiRequest('/assessments/' + assessmentId + '/rubrics', {
    method: 'PUT', body: JSON.stringify({ paperId, revision, rubrics, approve })
  });
}

export function listSubmissions(assessmentId) {
  return apiRequest('/assessments/' + assessmentId + '/submissions');
}
export function getSubmission(id) { return apiRequest('/submissions/' + id); }
export function saveSubmission(assessmentId, id, revision, studentName, answers, paper) {
  return apiRequest(id ? '/submissions/' + id : '/assessments/' + assessmentId + '/submissions', {
    method: id ? 'PUT' : 'POST',
    body: JSON.stringify({ revision, studentName, answers, ...(id ? {} : { paperId: paper.id, revision: paper.revision }) })
  });
}
export function evaluateSubmission(id, revision) {
  return apiRequest('/submissions/' + id + '/evaluate', { method: 'POST', body: JSON.stringify({ revision }) });
}
export function saveEvaluation(id, revision, review, finalize) {
  return apiRequest('/submissions/' + id + '/review', { method: 'PUT', body: JSON.stringify({ revision, review, finalize }) });
}
export async function downloadFeedback(id) {
  const response = await fetch('/api/submissions/' + id + '/feedback.pdf');
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.message || 'Could not download feedback.');
  }
  if (!response.headers.get('content-type')?.includes('application/pdf')) throw new Error('The server did not return a PDF.');
  savePdf(await response.blob(), 'student-feedback.pdf');
}

export function getPublication(id) { return apiRequest('/assessments/' + id + '/publication'); }
export function publishPaper(id, paperId, revision) {
  return apiRequest('/assessments/' + id + '/publication', {
    method: 'POST', body: JSON.stringify({ paperId, revision })
  });
}
export function closePublication(id, publicationId) {
  return apiRequest('/assessments/' + id + '/publications/' + publicationId + '/close', { method: 'POST' });
}
export function bulkEvaluate(id, submissions) {
  return apiRequest('/assessments/' + id + '/evaluations/bulk', {
    method: 'POST', body: JSON.stringify({ submissions })
  });
}
export function getPublishedPaper(id) { return apiRequest('/publications/' + id); }
export function submitPublishedPaper(id, submissionKey, studentName, answers) {
  return apiRequest('/publications/' + id + '/submissions', {
    method: 'POST', body: JSON.stringify({ submissionKey, studentName, answers })
  });
}

export function previewCsvImport(assessmentId, paperId, revision, csv) {
  return apiRequest('/assessments/' + assessmentId + '/csv-import/preview', {
    method: 'POST', body: JSON.stringify({ paperId, revision, csv })
  });
}
export function commitCsvImport(assessmentId, paperId, revision, importId, csv) {
  return apiRequest('/assessments/' + assessmentId + '/csv-import', {
    method: 'POST', body: JSON.stringify({ paperId, revision, importId, csv })
  });
}
export const saveFile = savePdf;

export function listTeachingDocuments() { return apiRequest('/teaching-documents'); }
export async function uploadTeachingDocument(metadata, file) {
  const body = new FormData();
  for (const [key, value] of Object.entries(metadata)) body.append(key, value);
  body.append('file', file);
  const response = await fetch('/api/teaching-documents', { method: 'POST', body });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Could not upload the document.');
  return data;
}
export function updateTeachingDocument(id, metadata) {
  return apiRequest('/teaching-documents/' + id, { method: 'PUT', body: JSON.stringify(metadata) });
}
export function deleteTeachingDocument(id) {
  return apiRequest('/teaching-documents/' + id, { method: 'DELETE' });
}
