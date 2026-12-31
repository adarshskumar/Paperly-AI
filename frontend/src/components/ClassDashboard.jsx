import React, { useEffect, useState } from 'react';
import { getPublication, publishPaper, closePublication, bulkEvaluate } from '../api.js';
import CsvImportPanel from './CsvImportPanel.jsx';

const working = job => job && ['QUEUED', 'RUNNING', 'RETRYING'].includes(job.status);
const displayStatus = row => working(row.job) ? 'Evaluating'
  : row.status === 'FINALIZED' ? 'Finalized'
  : row.status === 'REVIEW' ? 'Awaiting review'
  : row.job?.status === 'FAILED' ? 'Evaluation failed' : 'Ready to evaluate';
const eligible = row => row.status === 'DRAFT' && !working(row.job);

function PublicationPanel({ assessmentId, paper, blocked, active }) {
  const [publication, setPublication] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    getPublication(assessmentId).then(result => { if (!cancelled) setPublication(result.publication); })
      .catch(err => { if (!cancelled) setError(err.message || 'Could not load publication.'); });
    return () => { cancelled = true; };
  }, [assessmentId, active]);

  const ready = !paper.questions.some(q => q.type !== 'MCQ') || Boolean(paper.rubricApprovedAt);
  const link = publication ? window.location.origin + '/take/' + publication.id : '';
  const current = publication?.paperId === paper.id && publication?.revision === paper.revision;
  async function publish() {
    if (publication && !window.confirm('Publish the latest paper? The previous student link will close.')) return;
    setBusy(true); setError(''); setCopied(false);
    try { setPublication((await publishPaper(assessmentId, paper.id, paper.revision)).publication); }
    catch (err) { setError(err.message || 'Could not publish.'); }
    finally { setBusy(false); }
  }
  async function close() {
    if (!window.confirm('Close this student link? Existing submissions will remain.')) return;
    setBusy(true); setError('');
    try { await closePublication(assessmentId, publication.id); setPublication(null); setCopied(false); }
    catch (err) { setError(err.message || 'Could not close the link.'); }
    finally { setBusy(false); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(link); setCopied(true); }
    catch { setError('Copy the student link from the field below.'); }
  }
  return <section className="publication-panel">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><p className="eyebrow">STUDENT PORTAL</p><h3>Publish assessment</h3>
        <p className="muted">{publication ? 'Student link is open.' : 'Share a link for students to submit answers directly.'}</p>
      </div>
      {(!publication || !current) && <button className="btn-primary" type="button"
        disabled={busy || blocked || !ready} onClick={publish}>{publication ? 'Publish latest version' : 'Publish assessment'}</button>}
    </div>
    {!ready && <p className="muted">Approve written-question rubrics before publishing.</p>}
    {blocked && <p className="muted">Save pending assessment edits before publishing.</p>}
    {publication && <>
      {!current && <p className="muted">The open link uses an earlier saved version.</p>}
      <label className="field">Student link<input readOnly value={link} onFocus={e => e.target.select()} /></label>
      <div className="editor-actions">
        <button type="button" onClick={copy}>Copy link</button>
        <a href={link} target="_blank" rel="noreferrer">Preview student page</a>
        <button type="button" disabled={busy} onClick={close}>Close link</button>
      </div>
      {copied && <p role="status" className="notice">Link copied.</p>}
    </>}
    {error && <p role="alert" className="error">{error}</p>}
    <p className="muted">Local prototype. Use fictional student data until teacher and student access controls are in place.</p>
  </section>;
}

export default function ClassDashboard({ assessmentId, paper, blocked, active, list, listError, onOpen, onNew, onRefresh }) {
  const [showImport, setShowImport] = useState(false);
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const visible = list.filter(row => filter === 'all' || displayStatus(row) === filter);
  const selectable = visible.filter(eligible);
  const picked = list.filter(row => selected.includes(row.id) && eligible(row)).slice(0, 100);
  function toggle(id) {
    setSelected(current => current.includes(id) ? current.filter(x => x !== id) : [...current, id]);
  }
  function selectVisible() {
    const ids = selectable.slice(0, 100).map(row => row.id);
    setSelected(current => ids.every(id => current.includes(id)) ? [] : ids);
  }
  async function evaluate(rows) {
    if (!rows.length || busy) return;
    setBusy(true); setError(''); setMessage('');
    let accepted = 0;
    const failed = [];
    try {
      for (let start = 0; start < rows.length; start += 100) {
        const batch = rows.slice(start, start + 100).map(({ id, revision }) => ({ id, revision }));
        const { results } = await bulkEvaluate(assessmentId, batch);
        accepted += results.filter(r => r.jobId).length;
        failed.push(...results.filter(r => r.error));
      }
      setSelected(failed.map(r => r.id));
    } catch (err) { setError(err.message || 'Could not queue all evaluations. Refresh before retrying.'); }
    finally {
      setMessage(accepted + ' evaluation job(s) queued.' + (failed.length ? ' ' + failed.length + ' changed or unavailable.' : ''));
      await onRefresh();
      setBusy(false);
    }
  }
  return <>
    <PublicationPanel assessmentId={assessmentId} paper={paper} blocked={blocked} active={active} />
    <section className="csv-entry">
      <button type="button" aria-expanded={showImport} onClick={() => setShowImport(!showImport)}>
        {showImport ? 'Hide CSV import' : 'Import CSV'}
      </button>
      {showImport && <CsvImportPanel assessmentId={assessmentId} paper={paper} blocked={blocked} onImported={onRefresh} />}
    </section>
    <section className="class-dashboard">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><p className="eyebrow">CLASS REVIEW</p><h3>Submission dashboard</h3>
          <p className="muted">{list.length} submission(s) · {list.filter(r => displayStatus(r) === 'Awaiting review').length} awaiting review</p>
        </div>
        <button type="button" onClick={onNew}>Enter submission manually</button>
      </div>
      <div className="dashboard-actions">
        <label>Filter status
          <select value={filter} onChange={e => setFilter(e.target.value)}>
            <option value="all">All statuses</option>
            {['Ready to evaluate', 'Evaluating', 'Awaiting review', 'Finalized', 'Evaluation failed'].map(s => <option key={s}>{s}</option>)}
          </select>
        </label>
        <button type="button" disabled={!selectable.length} onClick={selectVisible}>Select ready rows</button>
        <button type="button" disabled={!list.some(eligible) || busy}
          onClick={() => evaluate(list.filter(eligible))}>Evaluate all ready</button>
        <button className="btn-primary" type="button" disabled={!picked.length || busy} onClick={() => evaluate(picked)}>
          {busy ? 'Queueing…' : 'Evaluate selected (' + picked.length + ')'}
        </button>
        <button type="button" onClick={onRefresh}>Refresh</button>
      </div>
      {(error || listError) && <p className="error" role="alert">{error || listError}</p>}
      {message && <p className="notice" role="status">{message}</p>}
      {!visible.length ? <p className="muted">No submissions to display yet.</p> :
        <div className="table-scroll"><table>
          <thead><tr><th>Select</th><th>Student</th><th>Status</th><th>Score</th><th>Action</th></tr></thead>
          <tbody>{visible.map(row => <tr key={row.id}>
            <td><input type="checkbox" aria-label={'Select ' + row.studentName} disabled={!eligible(row)}
              checked={selected.includes(row.id) && eligible(row)} onChange={() => toggle(row.id)} /></td>
            <td className="font-semibold">{row.studentName}</td>
            <td><span className="status-pill">{displayStatus(row)}</span></td>
            <td>{row.earnedMarks == null ? '—' : row.earnedMarks + ' / ' + row.maxMarks}</td>
            <td><button type="button" onClick={() => onOpen(row.id)}>{row.status === 'FINALIZED' ? 'View' : 'Open'}</button></td>
          </tr>)}</tbody>
        </table></div>}
    </section>
  </>;
}
