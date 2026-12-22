export async function apiRequest(path, options = {}) {
  const response = await fetch('/api' + path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers }
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message || 'The server could not complete the request.');
  return data;
}

export function saveDraft(assessment, id) {
  return apiRequest('/assessments' + (id ? '/' + id : ''), {
    method: id ? 'PUT' : 'POST',
    body: JSON.stringify(assessment)
  });
}
