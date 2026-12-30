import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import StudentPortal from './components/StudentPortal.jsx';
import './styles.css';

const studentRoute = window.location.pathname.match(/^\/take\/([0-9a-f-]+)\/?$/i);
createRoot(document.getElementById('root')).render(studentRoute
  ? <StudentPortal publicationId={studentRoute[1]} /> : <App />);
