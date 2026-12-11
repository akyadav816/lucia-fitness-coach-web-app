# Demo videos (dev only)

In development the API serves this folder at `/media`, so the app can play
exercise demo clips without a CDN. Put one clip per move at
`media/exercises/<exercise id>.mp4` (for example `media/exercises/squat.mp4`).
The ids are in `app/src/content/exercises.ts`; the recording spec is in
`docs/demo-videos.md`.

Video files are git-ignored. In production the clips live on a CDN and the app
is built with `EXPO_PUBLIC_MEDIA_BASE_URL` pointing at it.
