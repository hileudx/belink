import { createFileRoute } from '@tanstack/react-router';
import Page from '@/pages/main/packages/page';

export const Route = createFileRoute('/_main/packages')({ component: Page });
