import React, { useEffect, useState } from 'react';
import { validateAssessment } from './validation.js';
import { apiRequest, saveDraft, generatePaper, savePaperEdits } from './api.js';
import QuestionPaper from './components/QuestionPaper.jsx';

const fields = [
  { name: 'subject', label: 'Subject', placeholder: 'e.g. Science' },
  { name: 'grade', label: 'Grade', placeholder: 'e.g. Grade 8' },
  { name: 'topic', label: 'Topic', placeholder: 'e.g. Photosynthesis' },
  { name: 'marks', label: 'Total marks', placeholder: 'e.g. 40', type: 'number' }
];
const emptyForm = { subject: '', grade: '', topic: '', marks: '' };

export default function App() {
  // handle assessment form, saved drafts and user interactions
  const [form, setForm] = useState(emptyForm); // form -- holds the current input values. setForm updates them
  const [errors, setErrors] = useState({});
  const [drafts, setDrafts] = useState([]);
  const [draftId, setDraftId] = useState(null);
  const [message, setMessage] = useState('');
  const [requestError, setRequestError] = useState('');
  const [listError, setListError] = useState('');
  const [busy, setBusy] = useState(false);
  const [paper, setPaper] = useState(null);
  const [paperDirty, setPaperDirty] = useState(false);
  const [dirty, setDirty] = useState(true);

  // 	Fetches saved drafts
  async function refreshDrafts() {
    try {
      const data = await apiRequest('/assessments');
      setDrafts(data.drafts);
      setListError('');
    } catch {
      setListError('Could not load drafts. Check the API and database connection.');
    }
  }

  useEffect(() => { void refreshDrafts(); }, []);

  useEffect(() => {
    if (!paperDirty) return;
    function warn(event) { event.preventDefault(); event.returnValue = ''; }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [paperDirty]);

  function canDiscardPaper() {
    return !paperDirty || window.confirm('Discard unsaved question edits?');
  }

  async function saveQuestionEdits(paperId, revision, questions) {
    setBusy(true);
    try {
      const result = await savePaperEdits(draftId, paperId, revision, questions);
      setPaper(result.paper);
      setPaperDirty(false);
      setMessage('Question paper saved.');
    } finally {
      setBusy(false);
    }
  }

  // 	Updates input state
  function updateField(event) {
    const { name, value } = event.target;
    setForm(current => ({ ...current, [name]: value }));
    setErrors(current => ({ ...current, [name]: undefined }));
    setMessage('');
    setRequestError('');
    setDirty(true);
  }

  // Validates and saves the form
  async function handleSubmit(event) {
    event.preventDefault();
    const assessment = {
      subject: form.subject.trim(),
      grade: form.grade.trim(),
      topic: form.topic.trim(),
      marks: form.marks === '' ? null : Number(form.marks)
    };
    const nextErrors = validateAssessment(assessment);
    setErrors(nextErrors);
    setMessage('');
    setRequestError('');
    if (Object.keys(nextErrors).length) return;

    setBusy(true);
    try {
      const { draft } = await saveDraft(assessment, draftId); // calls API helper to save the assessment
      setDraftId(draft.id);
      setDirty(false);
      setMessage('Draft saved.');
      await refreshDrafts();
    } catch (error) {
      setRequestError(error.message || 'Could not save the draft.');
    } finally {
      setBusy(false);
    }
  }

  // 	Loads a selected draft into the form
  async function openDraft(id) {
    if (!canDiscardPaper()) return;
    setBusy(true);
    setRequestError('');
    setMessage('');
    try {
      const { draft } = await apiRequest('/assessments/' + id);
      setForm({ subject: draft.subject, grade: draft.grade, topic: draft.topic, marks: String(draft.marks) });
      setDraftId(draft.id);
      setPaper(draft.paper);
      setPaperDirty(false);
      setDirty(false);
      setErrors({});
      setMessage('Draft opened.');
    } catch (error) {
      setRequestError(error.message || 'Could not open the draft.');
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerate() {
    if (!draftId || dirty || busy) return;
    if (paper && !window.confirm(paperDirty
      ? 'Replace the paper and discard unsaved question edits?'
      : 'Replace the existing question paper?')) return;
    setBusy(true);
    setMessage('');
    setRequestError('');
    try {
      const result = await generatePaper(draftId, paper?.id, paper?.revision);
      setPaper(result.paper);
      setPaperDirty(false);
      setMessage('Question paper generated and saved.');
    } catch (error) {
      setRequestError(error.message || 'Could not generate the paper.');
    } finally {
      setBusy(false);
    }
  }

  // Clears the form
  function newDraft() {
    if (!canDiscardPaper()) return;
    setPaperDirty(false);
    setForm(emptyForm);
    setDraftId(null);
    setPaper(null);
    setDirty(true);
    setErrors({});
    setMessage('');
    setRequestError('');
  }

  return (
    <main className="workspace">
      <header>
        <p className="eyebrow">PAPERLY AI</p>
        <h1>{draftId ? 'Edit assessment draft' : 'Create an assessment'}</h1>
        <p className="intro">Save the essentials for your question paper.</p>
      </header>
      <form onSubmit={handleSubmit} noValidate>
        {fields.map(({ name, label, placeholder, type = 'text' }) => (
          <div className="field" key={name}>
            <label htmlFor={name}>{label}</label>
            <input id={name} name={name} type={type} placeholder={placeholder}
              value={form[name]} onChange={updateField} disabled={busy}
              aria-invalid={Boolean(errors[name])}
              aria-describedby={errors[name] ? name + '-error' : undefined}
              {...(type === 'number' ? { min: 1, max: 1000, step: 1 } : {})} />
            {errors[name] && <span className="error" id={name + '-error'}>{errors[name]}</span>}
          </div>
        ))}
        <button type="submit" disabled={busy}>{busy ? 'Working…' : draftId ? 'Update draft' : 'Save draft'}</button>
        {message && <p role="status">{message}</p>}
        {requestError && <p className="error" role="alert">{requestError}</p>}
      </form>
      {draftId && (
        <section className="preview">
          <button type="button" disabled={busy || dirty} onClick={handleGenerate}>
            {paper ? 'Regenerate questions' : 'Generate questions'}
          </button>
          {dirty && <p>Save your changes before generating.</p>}
        </section>
      )}
      {paper && <QuestionPaper key={paper.id + ':' + paper.revision} paper={paper} draft={form}
        busy={busy} onDirtyChange={setPaperDirty} onSave={saveQuestionEdits} />}
      <section className="preview">
        <h2>Saved drafts</h2>
        <button type="button" disabled={busy} onClick={newDraft}>New draft</button>
        {listError && <p className="error" role="alert">{listError}</p>}
        <button type="button" disabled={busy} onClick={refreshDrafts}>Refresh list</button>
        {!listError && drafts.length === 0 && <p>No drafts saved yet.</p>}
        <ul>
          {drafts.map(draft => (
            <li key={draft.id}>
              <button type="button" disabled={busy} onClick={() => openDraft(draft.id)}>
                {draft.subject} · {draft.grade} · {draft.topic}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
