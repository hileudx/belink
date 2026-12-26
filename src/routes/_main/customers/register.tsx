import { createFileRoute } from '@tanstack/react-router';
import Page from '@/pages/main/customers/register/page';

export const Route = createFileRoute('/_main/customers/register')({ component: Page });
