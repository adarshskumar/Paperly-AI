import React, { useState } from 'react';
import { previewCsvImport, commitCsvImport, saveFile } from '../api.js';

export default function CsvImportPanel({ assessmentId, paper, blocked, onImported }) {
  const [csv, setCsv] = useState('');
  const [filename, setFilename] = useState('');
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const ready = !paper.questions.some(q => q.type !== 'MCQ') || Boolean(paper.rubricApprovedAt);
  const stale = preview && (preview.paperId !== paper.id || preview.revision !== paper.revision);

  function template() {
    const headers = ['student_name', ...paper.questions.map((_, i) => 'Q' + (i + 1))].join(',') + '\r\n';
    saveFile(new Blob([headers], { type: 'text/csv;charset=utf-8' }), 'student-answers-template.csv');
  }
  function change(value) {
    setCsv(value); setPreview(null); setError(''); setMessage('');
  }
  async function readFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setPreview(null); setError(''); setMessage('');
    if (file.size > 512 * 1024) { setError('Choose a CSV file of at most 512 KB.'); event.target.value = ''; return; }
    try { const text = await file.text(); change(text); setFilename(file.name); }
    catch { setError('Could not read the CSV file.'); }
  }
  async function validate() {
    if (!csv.trim() || busy || blocked || !ready) return;
    if (new TextEncoder().encode(csv).length > 512 * 1024) { setError('CSV must be at most 512 KB.'); return; }
    setBusy(true); setError(''); setMessage(''); setPreview(null);
    try {
      const result = await previewCsvImport(assessmentId, paper.id, paper.revision, csv);
      setPreview({ ...result.preview, paperId: paper.id, revision: paper.revision });
    } catch (err) { setError(err.message || 'Could not validate the CSV.'); }
    finally { setBusy(false); }
  }
  async function commit() {
    if (!preview?.valid || stale || busy || blocked) return;
    setBusy(true); setError('');
    try {
      const result = await commitCsvImport(assessmentId, preview.paperId, preview.revision, preview.importId, csv);
      setMessage(result.count + ' submission(s) imported.');
      setPreview(null); setCsv(''); setFilename('');
      await onImported();
    } catch (err) { setError(err.message || 'Import failed. You can retry this preview.'); }
    finally { setBusy(false); }
  }

  return <section className="csv-panel" aria-label="CSV import">
    <div>
      <p className="eyebrow">BULK ENTRY</p>
      <h3>Import student answers</h3>
      <p className="muted">Upload a UTF-8 CSV or paste its contents. Use student_name and Q1, Q2… columns in any order.</p>
    </div>
    <div className="dashboard-actions">
      <button type="button" onClick={template}>Download CSV template</button>
    </div>
    <details className="csv-guide">
      <summary>Question column guide</summary>
      <ol>{paper.questions.map((q, i) => <li key={q.id}>
        <strong>Q{i + 1}</strong> · {q.question}
        {q.type === 'MCQ' && <span> — Use A–D or the exact option text. {q.options.map((o, n) => String.fromCharCode(65 + n) + '. ' + o).join(' · ')}</span>}
      </li>)}</ol>
      <p>Blank answers are allowed. Each row needs a name and at least one answer. Quote fields containing commas or newlines.</p>
    </details>
    <label className="field">CSV file
      <input type="file" accept=".csv,text/csv" disabled={busy} onChange={readFile} />
    </label>
    {filename && <p className="muted">Selected file: {filename}</p>}
    <label className="field">CSV contents
      <textarea rows={5} value={csv} disabled={busy} placeholder={'student_name,Q1,Q2\nAlex,B,Water'}
        onChange={e => { change(e.target.value); setFilename(''); }} />
    </label>
    {!ready && <p className="muted">Approve written-question rubrics before importing.</p>}
    {blocked && <p className="muted">Save pending assessment edits before importing.</p>}
    <button className="btn-primary" type="button" disabled={busy || blocked || !ready || !csv.trim()} onClick={validate}>
      {busy ? 'Working…' : 'Validate and preview'}
    </button>
    {error && <p className="error" role="alert">{error}</p>}
    {message && <p className="notice" role="status">{message}</p>}
    {preview && <div className="csv-preview">
      <h4>Import preview</h4>
      <p className="muted">{preview.rows.length} row(s) · {preview.rows.filter(r => r.errors.length).length} invalid</p>
      {stale && <p className="error">The paper changed. Validate the CSV again.</p>}
      {preview.warnings.map(w => <p className="csv-warning" key={w}>{w}</p>)}
      <div className="csv-preview-rows">
        {preview.rows.map(row => <div className="csv-row" key={row.line}>
          <strong>Line {row.line} · {row.studentName || 'Missing name'}</strong>
          {row.errors.map(e => <p className="error" key={e}>{e}</p>)}
          <details><summary>View answers</summary>
            {row.answers.map((a, i) => <p key={a.questionId}>Q{i + 1}: {a.answer || 'Blank'}</p>)}
          </details>
        </div>)}
      </div>
      <button className="btn-primary" type="button" disabled={!preview.valid || stale || busy || blocked} onClick={commit}>
        Import {preview.rows.length} submission(s)
      </button>
      {!preview.valid && <p className="muted">Fix the invalid rows and validate again. No submissions have been created.</p>}
    </div>}
  </section>;
}
