import { createFileRoute } from '@tanstack/react-router';
import Page from '@/pages/main/hotspot/page';

export const Route = createFileRoute('/_main/hotspot')({ component: Page });
