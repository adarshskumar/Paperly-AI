import React, { useEffect, useMemo, useState } from 'react';
import { deleteTeachingDocument, listTeachingDocuments, updateTeachingDocument, uploadTeachingDocument } from '../api.js';

const empty = { title: '', subject: '', grade: '', description: '' };
const maxBytes = 50 * 1024 * 1024;

export default function TeachingLibrary({ onBack }) {
  const [documents, setDocuments] = useState([]);
  const [form, setForm] = useState(empty);
  const [file, setFile] = useState(null);
  const [editing, setEditing] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [subject, setSubject] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;
    listTeachingDocuments().then(({ documents }) => { if (active) setDocuments(documents); })
      .catch(e => { if (active) setError(e.message || 'Could not load documents.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const subjects = useMemo(() => [...new Set(documents.map(d => d.subject))].sort(), [documents]);
  const filtered = documents.filter(d => (!subject || d.subject === subject) &&
    [d.title, d.subject, d.grade, d.fileName].some(v => v.toLowerCase().includes(search.trim().toLowerCase())));

  function closeForm() {
    setForm(empty); setFile(null); setEditing(null); setFormOpen(false); setError('');
  }
  function startEdit(document) {
    setForm({ title: document.title, subject: document.subject, grade: document.grade, description: document.description });
    setEditing(document.id); setFile(null); setFormOpen(true); setError(''); setNotice('');
  }
  async function submit(event) {
    event.preventDefault();
    setError(''); setNotice('');
    if (!form.title.trim() || !form.subject.trim() || !form.grade.trim()) {
      setError('Title, subject and grade are required.'); return;
    }
    if (!editing && (!file || !/\.(pdf|docx|txt|md)$/i.test(file.name) || !file.size || file.size > maxBytes)) {
      setError('Choose a non-empty PDF, DOCX, TXT or Markdown file up to 50 MB.'); return;
    }
    setBusy(true);
    try {
      const result = editing
        ? await updateTeachingDocument(editing, form)
        : await uploadTeachingDocument(form, file);
      setDocuments(current => editing ? current.map(d => d.id === editing ? result.document : d) : [result.document, ...current]);
      setNotice(editing ? 'Document details updated.' : 'Document uploaded.');
      closeForm();
    } catch (e) { setError(e.message || 'Could not save the document.'); }
    finally { setBusy(false); }
  }
  async function remove(document) {
    if (!window.confirm('Delete "' + document.title + '" from the library?')) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await deleteTeachingDocument(document.id);
      setDocuments(current => current.filter(d => d.id !== document.id));
      if (editing === document.id) closeForm();
      if (subject === document.subject) setSubject('');
      setNotice('Document deleted.');
    } catch (e) { setError(e.message || 'Could not delete the document.'); }
    finally { setBusy(false); }
  }

  return <section className="space-y-5">
    <header className="workspace-header">
      <p className="eyebrow">TEACHING RESOURCES</p>
      <h1 className="text-3xl font-bold tracking-tight text-slate-950 sm:text-4xl">Teaching library</h1>
      <p className="header-description">Keep textbooks, lesson notes and reference documents together.</p>
    </header>
    <div className="flex flex-wrap gap-3">
      <button type="button" className="btn-primary" disabled={busy} onClick={() => {
        setForm(empty); setFile(null); setEditing(null); setFormOpen(true); setError(''); setNotice('');
      }}>Upload document</button>
      <button type="button" className="library-secondary" onClick={onBack}>Back to assessment</button>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    {formOpen && <form className="content-card space-y-4" onSubmit={submit}>
      <h2 className="section-title">{editing ? 'Edit document details' : 'Upload a document'}</h2>
      <div className="form-grid">
        {[['title', 'Title', 160], ['subject', 'Subject', 100], ['grade', 'Grade', 60]].map(([key, label, max]) =>
          <div className="field" key={key}><label htmlFor={'doc-' + key}>{label}</label>
            <input id={'doc-' + key} value={form[key]} maxLength={max} required disabled={busy}
              onChange={e => setForm({ ...form, [key]: e.target.value })} /></div>)}
      </div>
      <div className="field"><label htmlFor="doc-description">Description (optional)</label>
        <input id="doc-description" value={form.description} maxLength={1000} disabled={busy}
          onChange={e => setForm({ ...form, description: e.target.value })} /></div>
      {!editing && <div className="field"><label htmlFor="doc-file">File</label>
        <input id="doc-file" type="file" accept=".pdf,.docx,.txt,.md" required disabled={busy}
          onChange={e => { const next = e.target.files?.[0] || null; setFile(next);
            if (next && !form.title) setForm(current => ({ ...current, title: next.name.replace(/\.[^.]+$/, '') })); }} />
        <span className="muted">PDF, DOCX, TXT or Markdown, up to 50 MB.</span></div>}
      <div className="flex gap-3">
        <button className="btn-primary" disabled={busy} type="submit">{busy ? 'Saving…' : editing ? 'Save details' : 'Upload'}</button>
        <button className="library-secondary" type="button" disabled={busy} onClick={closeForm}>Cancel</button>
      </div>
    </form>}
    <div className="content-card space-y-4">
      <h2 className="section-title">Documents</h2>
      <div className="form-grid">
        <div className="field"><label htmlFor="doc-search">Search library</label>
          <input id="doc-search" placeholder="Title, subject, grade or filename" value={search} onChange={e => setSearch(e.target.value)} /></div>
        <div className="field"><label htmlFor="doc-subject">Subject</label>
          <select id="doc-subject" value={subject} onChange={e => setSubject(e.target.value)}>
            <option value="">All subjects</option>{subjects.map(s => <option key={s}>{s}</option>)}
          </select></div>
      </div>
      {loading ? <p className="muted">Loading documents…</p> : !filtered.length ?
        <p className="muted">{documents.length ? 'No matching documents.' : 'No documents yet. Upload your first teaching resource.'}</p> :
        <ul className="space-y-3">{filtered.map(d => <li key={d.id} className="rounded-xl border border-slate-200 p-4">
          <h3 className="font-bold text-slate-900">{d.title}</h3>
          <p className="muted">{d.subject} · {d.grade} · {d.fileName} · {(d.sizeBytes / 1024).toFixed(1)} KB</p>
          {d.description && <p className="muted">{d.description}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <a className="library-secondary" href={'/api/teaching-documents/' + d.id + '/file'}>Download</a>
            <button className="library-secondary" type="button" disabled={busy} onClick={() => startEdit(d)}>Edit details</button>
            <button className="library-secondary text-red-700" type="button" disabled={busy} onClick={() => remove(d)}>Delete</button>
          </div>
        </li>)}</ul>}
    </div>
  </section>;
}
