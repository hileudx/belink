import { createFileRoute } from '@tanstack/react-router';
import Page from '@/pages/main/profile/page';

export const Route = createFileRoute('/_main/profile')({ component: Page });
