export function SetupNotice() {
  return (
    <div className="max-w-2xl">
      <h1 className="display text-7xl">Undercard</h1>
      <p className="mt-6 text-lg">The app is running, but it isn't connected to Supabase yet.</p>
      <ol className="mt-4 list-decimal space-y-2 pl-5 text-base">
        <li>Create a Supabase project and run the SQL in <code>supabase/migrations</code>, then <code>supabase/seed.sql</code>.</li>
        <li>Copy <code>.env.example</code> to <code>.env.local</code> and fill in the URL and keys.</li>
        <li>Restart <code>npm run dev</code>.</li>
      </ol>
      <p className="mt-4 text-muted">The README walks through each step.</p>
    </div>
  );
}
