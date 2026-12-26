import { createFileRoute } from '@tanstack/react-router';
import Page from '@/pages/main/users/page';

export const Route = createFileRoute('/_main/users')({ component: Page });
