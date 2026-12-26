import { createFileRoute } from '@tanstack/react-router';
import Page from '@/pages/main/customers/page';

export const Route = createFileRoute('/_main/customers/')({ component: Page });
