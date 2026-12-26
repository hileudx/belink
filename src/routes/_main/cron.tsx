import { createFileRoute } from '@tanstack/react-router';
import Page from '@/pages/main/cron/page';

export const Route = createFileRoute('/_main/cron')({ component: Page });
