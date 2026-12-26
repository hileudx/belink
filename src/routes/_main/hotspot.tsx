import { createFileRoute } from '@tanstack/react-router';
import { validateHotspotSearch } from '@/lib/client/search';
import Page from '@/pages/main/hotspot/page';

export const Route = createFileRoute('/_main/hotspot')({ component: Page, validateSearch: validateHotspotSearch });
