import { createFileRoute } from '@tanstack/react-router';
import Page from '@/pages/main/routers/page';

export const Route = createFileRoute('/_main/routers')({ component: Page });
