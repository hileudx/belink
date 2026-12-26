import { createFileRoute } from '@tanstack/react-router';
import Page from '@/pages/main/customers/import/page';

export const Route = createFileRoute('/_main/customers/import')({ component: Page });
