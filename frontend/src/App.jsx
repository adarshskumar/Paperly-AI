import React, { useState } from 'react';
import { validateAssessment } from './validation.js';

const fields = [
  { name: 'subject', label: 'Subject', placeholder: 'e.g. Science' },
  { name: 'grade', label: 'Grade', placeholder: 'e.g. Grade 8' },
  { name: 'topic', label: 'Topic', placeholder: 'e.g. Photosynthesis' },
  { name: 'marks', label: 'Total marks', placeholder: 'e.g. 40', type: 'number' }
];

export default function App() {
  const [form, setForm] = useState({ subject: '', grade: '', topic: '', marks: '' });
  const [errors, setErrors] = useState({});
  const [preview, setPreview] = useState(null);

  function updateField(event) {
    const { name, value } = event.target;
    setForm(current => ({ ...current, [name]: value }));
    setErrors(current => ({ ...current, [name]: undefined }));
    setPreview(null);
  }

  function handleSubmit(event) {
    event.preventDefault();
    const assessment = {
      subject: form.subject.trim(),
      grade: form.grade.trim(),
      topic: form.topic.trim(),
      marks: form.marks === '' ? null : Number(form.marks)
    };
    const nextErrors = validateAssessment(assessment);
    setErrors(nextErrors);
    setPreview(Object.keys(nextErrors).length ? null : assessment);
  }

  return (
    <main className="workspace">
      <header>
        <p className="eyebrow">TEACHER WORKSPACE</p>
        <h1>Create an assessment</h1>
        <p className="intro">Start with the essentials for your question paper.</p>
      </header>
      <form onSubmit={handleSubmit} noValidate>
        {fields.map(({ name, label, placeholder, type = 'text' }) => (
          <div className="field" key={name}>
            <label htmlFor={name}>{label}</label>
            <input id={name} name={name} type={type} placeholder={placeholder}
              value={form[name]} onChange={updateField}
              aria-invalid={Boolean(errors[name])}
              aria-describedby={errors[name] ? name + '-error' : undefined}
              {...(type === 'number' ? { min: 1, max: 1000, step: 1 } : {})} />
            {errors[name] && <span className="error" id={name + '-error'}>{errors[name]}</span>}
          </div>
        ))}
        <button type="submit">Preview assessment</button>
      </form>
      {preview && (
        <section className="preview" aria-live="polite">
          <h2>Assessment preview</h2>
          <dl>
            {fields.map(({ name, label }) => (
              <React.Fragment key={name}>
                <dt>{label}</dt><dd>{preview[name]}</dd>
              </React.Fragment>
            ))}
          </dl>
        </section>
      )}
    </main>
  );
}
