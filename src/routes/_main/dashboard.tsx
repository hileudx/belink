import { createFileRoute } from '@tanstack/react-router';
import Page from '@/pages/main/dashboard/page';

export const Route = createFileRoute('/_main/dashboard')({ component: Page });
