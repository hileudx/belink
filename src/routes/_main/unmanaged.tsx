import { createFileRoute } from '@tanstack/react-router';
import Page from '@/pages/main/unmanaged/page';
import { validateUnmanagedSearch } from '@/lib/client/search';

export const Route = createFileRoute('/_main/unmanaged')({ component: Page, validateSearch: validateUnmanagedSearch });
