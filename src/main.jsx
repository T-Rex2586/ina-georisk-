import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import './index.css';
import './styles/georisk.css';
import './styles/unified-green.css';
import './styles/home-poster.css';
import './styles/map-improvements.css';
import './styles/nav-pills.css';
import './styles/mlops.css';
import './styles/risk-page.css';
import './styles/dashboard-gold.css';
import './styles/prediksi-redesign.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
