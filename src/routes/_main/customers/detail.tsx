import { createFileRoute } from '@tanstack/react-router';
import Page from '@/pages/main/customers/detail/page';

export const Route = createFileRoute('/_main/customers/detail')({ component: Page });
