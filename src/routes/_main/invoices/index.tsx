import { createFileRoute } from '@tanstack/react-router';
import { validateInvoicesSearch } from '@/lib/client/search';
import Page from '@/pages/main/invoices/page';

export const Route = createFileRoute('/_main/invoices/')({ component: Page, validateSearch: validateInvoicesSearch });
