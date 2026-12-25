# 57-12 Planet Focus App

A weekly focus garden. One slot is **52 minutes of focus followed by 12 minutes of rest**.

## How to Use

1. Open the deployed site, or run `python3 -m http.server 8017 --bind 127.0.0.1` here and open http://127.0.0.1:8017/. Opening the file directly can block modules and 3D models.
2. Press **Start focus** to begin a 52-minute session.
3. The 12-minute rest starts automatically. The speaker button toggles the reminder at each transition.
4. The completed slot grows a flower on the local date and week when rest ends, even if you return later. The next focus session waits for Start.
5. Use **Pause** to stop the timer, **Reset** to return to a fresh work session, or **Complete Slot Manually** to add a completed slot right away.
6. Drag the planet with a mouse or finger to rotate it.
7. Use the expand icon beside the planet, then **Back** to return to the timer.
8. **Calendar** selects whole weeks (Monday through Sunday). Dots mark completed days. Arrows beside the planet browse weeks. Browsing never changes the active timer. **Today** returns to this week.
9. **Collection** lists all ten flowers, including previews. Select one for a rotatable close-up.

Guest progress stays in this browser on this site. Signed-in gardens have a separate cache and use Supabase. Use the same email on both devices and reload to see the latest saved weeks. Guest data is not automatically sent to an account.

## Weekly models

The ten themes rotate every Monday in a fixed cycle starting with Daisy Meadow on July 6, 2026. Each crystal starts bare. Each completed slot adds exactly one bloom. Flowers stay on the same weekly planet across midnight. The active Blender meshes and matching collection thumbnails live in `assets/botanical`. The GLBs are identical to `assets/models` at commit `ba36815`; use that revision of `tools/garden.py` to regenerate them in a separate checkout. Three.js renders the felt flowers in `garden.js` and the crystal, fibers and ribbon in `crystal.js`.

## Supabase Sync Setup

Create this table in the Supabase SQL editor before using cloud sync:

```sql
create table if not exists public.planet_states (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  week_key text not null,
  state jsonb not null,
  updated_at timestamptz not null default now(),
  unique (user_id, week_key)
);

alter table public.planet_states enable row level security;

create policy "Users can read their planet states"
  on public.planet_states
  for select
  using (auth.uid() = user_id);

create policy "Users can insert their planet states"
  on public.planet_states
  for insert
  with check (auth.uid() = user_id);

create policy "Users can update their planet states"
  on public.planet_states
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
```

In Supabase Auth settings, add the GitHub Pages URL to the allowed redirect URLs so email magic links can return to the app.

## Deploy with GitHub Pages

1. In GitHub, open this repository's settings.
2. Go to **Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**.
4. Select the `main` branch and the root folder.
5. Save. GitHub will publish the app and show the live URL when deployment is ready.

Publish index.html, style.css, script.js, garden.js, crystal.js, residents.js and the entire assets directory. No build step is required. Three.js, Nunito and Lucide icons are local; their licenses are in assets/vendor. Optional Supabase sign-in loads its client from jsDelivr.

## Planet residents

One resident visits each local day. The ladybug, sheep, rabbit and hedgehog appear in a shuffled order that stays consistent across reloads and devices on the same date. Tap the visitor to see its face for three seconds before it rolls back and resumes walking. Dragging rotates the planet. With reduced motion enabled, the visitor stays still and changes poses instantly.

To rebuild the rigged models with Blender 3.2.2, run `blender -b --factory-startup --python-exit-code 1 --python tools/residents.py`. This writes the editable scene to `work/residents.blend` and the web model to `assets/residents.glb`. The GLB uses local +Z for the belly and +Y for the head. Keep those axes and the mesh and bone names when editing. The walk cycles are driven at runtime in `residents.js`, not baked into the GLB.
