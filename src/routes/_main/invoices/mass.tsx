import { createFileRoute } from '@tanstack/react-router';
import Page from '@/pages/main/invoices/mass/page';

export const Route = createFileRoute('/_main/invoices/mass')({ component: Page });
