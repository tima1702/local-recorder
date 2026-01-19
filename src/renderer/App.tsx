import { HashRouter, Routes, Route } from 'react-router-dom';
import { Header } from './components';
import { HomePage, RecordingPage, SettingsPage } from './pages';
import styles from './App.module.css';

function App() {
  return (
    <HashRouter>
      <div className={styles.container}>
        <Header />
        <main className={styles.main}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/recording/:id" element={<RecordingPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Routes>
        </main>
      </div>
    </HashRouter>
  );
}

export default App;
