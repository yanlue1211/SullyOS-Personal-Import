import React from 'react';
import { createRoot } from 'react-dom/client';
import StorageUsagePanel from '../../components/settings/StorageUsagePanel';
createRoot(document.getElementById('root')!).render(<main><h1>本机存储</h1><StorageUsagePanel /></main>);
