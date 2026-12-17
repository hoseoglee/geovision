import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import PublicApp from './PublicApp';
import { PUBLIC } from './publicMode';
import './index.css';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import { unregisterServiceWorker } from './sw-register';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {PUBLIC ? <PublicApp /> : <App />}
  </React.StrictMode>,
);

// hermes 도메인 하위 경로로 서비스하므로 SW 미사용 — 같은 origin 의 다른 앱 캐시와 엉키지 않게
unregisterServiceWorker();
