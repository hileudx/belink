import { createFileRoute } from '@tanstack/react-router';
import Page from '@/pages/main/database/page';

export const Route = createFileRoute('/_main/database')({ component: Page });
