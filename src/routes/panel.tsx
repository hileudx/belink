import { createFileRoute } from '@tanstack/react-router';
import PanelPage from '@/pages/panel/page';

// Panel pengatur keseluruhan: hanya hidup di domain panel khusus
// (middleware menolaknya di domain tenant dan mode satu tenant).
export const Route = createFileRoute('/panel')({ component: PanelPage });
