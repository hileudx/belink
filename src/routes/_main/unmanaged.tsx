import { createFileRoute } from '@tanstack/react-router';
import Page from '@/pages/main/unmanaged/page';

export const Route = createFileRoute('/_main/unmanaged')({ component: Page });
