import { createFileRoute } from '@tanstack/react-router'
import { json } from '@/lib/server/auth';
async function GET() {
  return json({success:true,message:'GoBill Next.js API aktif'});
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/system')({
  server: {
    handlers: {
      GET: () => GET(),
    },
  },
})
