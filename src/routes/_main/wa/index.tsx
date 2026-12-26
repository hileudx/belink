import { createFileRoute } from '@tanstack/react-router';
import { validateWaSearch } from '@/lib/client/search';
import Page from '@/pages/main/wa/page';

export const Route = createFileRoute('/_main/wa/')({ component: Page, validateSearch: validateWaSearch });
