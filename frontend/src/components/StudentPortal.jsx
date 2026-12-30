import React, { useEffect, useRef, useState } from 'react';
import { getPublishedPaper, submitPublishedPaper } from '../api.js';

export default function StudentPortal({ publicationId }) {
  const [paper, setPaper] = useState(null);
  const [name, setName] = useState('');
  const [answers, setAnswers] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [received, setReceived] = useState(false);
  const submissionKey = useRef(null);
  useEffect(() => {
    let cancelled = false;
    getPublishedPaper(publicationId).then(result => {
      if (!cancelled) { setPaper(result.paper); submissionKey.current = result.submissionKey; }
    }).catch(err => { if (!cancelled) setError(err.message || 'Assessment unavailable.'); });
    return () => { cancelled = true; };
  }, [publicationId]);

  async function submit(event) {
    event.preventDefault();
    if (busy || !name.trim() || !paper) return;
    setBusy(true); setError('');
    try {
      // Keep the same reference on retry if the response was interrupted.
      if (!submissionKey.current) throw new Error('Reload the assessment before submitting.');
      await submitPublishedPaper(publicationId, submissionKey.current, name,
        paper.questions.map(q => ({ questionId: q.id, answer: answers[q.id] || '' })));
      setReceived(true);
    } catch (err) { setError(err.message || 'Could not submit. Please try again.'); }
    finally { setBusy(false); }
  }

  return <main className="student-portal">
    <div className="student-portal-content">
      <header className="workspace-header">
        <p className="eyebrow">PAPERLY AI · STUDENT ASSESSMENT</p>
        <h1>{received ? 'Submission received' : paper?.source.topic || 'Student assessment'}</h1>
        {paper && !received && <p className="header-description">
          {paper.source.subject} · {paper.source.grade} · {paper.source.marks} marks
        </p>}
      </header>
      {received ? <section className="content-card" role="status">
        <h2 className="section-title">Thank you</h2>
        <p className="muted">Your answers have been submitted to your teacher. You can close this page.</p>
      </section> : <>
        {error && <p className="error" role="alert">{error}</p>}
        {!paper && !error && <p role="status">Loading assessment…</p>}
        {paper && <form className="content-card space-y-5" onSubmit={submit}>
          <label className="field">Your name
            <input required maxLength={120} value={name} disabled={busy} onChange={e => setName(e.target.value)} />
          </label>
          {paper.questions.map((q, index) => <section key={q.id} className="submission-question">
            <h2>Question {index + 1} · {q.marks} marks</h2>
            <p>{q.question}</p>
            {q.type === 'MCQ' ? <fieldset disabled={busy} className="student-options">
              <legend className="sr-only">Choose an answer for question {index + 1}</legend>
              {q.options.map((option, i) => <label key={i}>
                <input type="radio" name={q.id} value={option} checked={answers[q.id] === option}
                  onChange={() => setAnswers(a => ({ ...a, [q.id]: option }))} />
                <span>{String.fromCharCode(65 + i)}. {option}</span>
              </label>)}
            </fieldset> : <label className="field">Your answer
              <textarea maxLength={12000} disabled={busy} value={answers[q.id] || ''}
                onChange={e => setAnswers(a => ({ ...a, [q.id]: e.target.value }))} />
            </label>}
          </section>)}
          <button className="btn-primary" type="submit" disabled={busy || !name.trim()}>
            {busy ? 'Submitting…' : 'Submit answers'}
          </button>
        </form>}
      </>}
    </div>
  </main>;
}
