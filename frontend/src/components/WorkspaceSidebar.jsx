import React, { useState } from 'react';

function Icon({ name, className = '' }) {
  const paths = {
    brand: <><path d="M4 5.5 12 3l8 2.5v11L12 20l-8-3.5z" /><path d="m8 8 8 2.5M8 12l5 1.5" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 5 5" /></>,
    file: <><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v5h4M9 12h6M9 16h6" /></>,
    refresh: <><path d="M20 8a8 8 0 0 0-14-2L3 9m0-5v5h5M4 16a8 8 0 0 0 14 2l3-3m0 5v-5h-5" /></>,
    menu: <><path d="M4 7h16M4 12h16M4 17h16" /></>
  };
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

export default function WorkspaceSidebar({ drafts, selectedId, error, busy, onNew, onOpen, onRefresh, onLibrary, libraryActive }) {
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState(false);
  const query = search.trim().toLowerCase();
  const filtered = drafts.filter(d => [d.topic, d.subject, d.grade].some(v => String(v).toLowerCase().includes(query)));

  return (
    <aside className="workspace-sidebar">
      <div className="sidebar-brand">
        <div className="brand-mark"><Icon name="brand" className="size-6" /></div>
        <div className="min-w-0 flex-1">
          <div className="text-lg font-bold tracking-tight text-slate-950">Paperly<span className="text-teal-700">AI</span></div>
          <div className="text-xs font-medium text-slate-500">Teacher workspace</div>
        </div>
        <button type="button" className="mobile-menu-button" aria-label="Toggle assessment sidebar"
          aria-expanded={expanded} onClick={() => setExpanded(!expanded)}><Icon name="menu" className="size-5" /></button>
      </div>
      <div className={expanded ? 'sidebar-body block' : 'sidebar-body hidden lg:block'}>
        <button type="button" className="new-assessment" disabled={busy}
          onClick={() => { onNew(); setExpanded(false); }}>
          <Icon name="plus" className="size-5" /> New assessment
        </button>
        <button type="button" className={libraryActive ? 'assessment-link selected mt-3' : 'assessment-link mt-3'}
          aria-current={libraryActive ? 'page' : undefined}
          onClick={() => { onLibrary?.(); setExpanded(false); }}>
          <Icon name="file" className="size-5 shrink-0" /> Teaching library
        </button>
        <div className="sidebar-heading">
          <h2>Saved assessments</h2>
          <button type="button" className="icon-button" aria-label="Refresh assessments" disabled={busy}
            onClick={onRefresh}><Icon name="refresh" className="size-4" /></button>
        </div>
        <label className="sidebar-search">
          <Icon name="search" className="size-4 shrink-0" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search assessments"
            aria-label="Search assessments" />
        </label>
        {error && <p className="sidebar-error" role="alert">{error}</p>}
        {!error && !filtered.length && <p className="sidebar-empty">{query ? 'No matching assessments.' : 'No saved assessments yet.'}</p>}
        <ul className="assessment-list">
          {filtered.map(d => <li key={d.id}>
            <button type="button" className={d.id === selectedId ? 'assessment-link selected' : 'assessment-link'}
              aria-current={d.id === selectedId ? 'page' : undefined} disabled={busy}
              onClick={() => { onOpen(d.id); setExpanded(false); }}>
              <Icon name="file" className="mt-0.5 size-5 shrink-0" />
              <span className="min-w-0">
                <span className="block truncate font-semibold">{d.topic}</span>
                <span className="mt-0.5 block truncate text-xs text-slate-500">{d.subject} · {d.grade}</span>
              </span>
            </button>
          </li>)}
        </ul>
      </div>
    </aside>
  );
}
