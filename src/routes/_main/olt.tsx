import { createFileRoute } from '@tanstack/react-router';
import Page from '@/pages/main/olt/page';

export const Route = createFileRoute('/_main/olt')({ component: Page });
