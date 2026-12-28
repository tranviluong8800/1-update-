import assert from 'node:assert/strict';
import {
  archiveMediaMimeType, buildArchiveDownloadUrl, isCommerciallyReusableArchiveLicense,
  parseArchiveDuration, searchInternetArchiveMedia, selectArchiveMediaFile,
} from '../src/services/internetArchiveMedia';
assert.equal(isCommerciallyReusableArchiveLicense('https://creativecommons.org/licenses/by/4.0/'), true);
assert.equal(isCommerciallyReusableArchiveLicense('https://creativecommons.org/licenses/by-sa/4.0/'), true);
assert.equal(isCommerciallyReusableArchiveLicense('https://creativecommons.org/publicdomain/mark/1.0/'), true);
assert.equal(isCommerciallyReusableArchiveLicense('https://creativecommons.org/licenses/by-nc/4.0/'), false);
assert.equal(isCommerciallyReusableArchiveLicense(''), false);
assert.equal(parseArchiveDuration('00:03:25'), 205);
assert.equal(parseArchiveDuration('01:02:03'), 3723);
assert.equal(parseArchiveDuration('90'), 90);
assert.equal(parseArchiveDuration('unknown'), undefined);
assert.equal(selectArchiveMediaFile([
  { name: 'cover.jpg', size: '1000' }, { name: 'song.ogg', size: '1000' }, { name: 'song.mp3', size: '1000' },
], 'music')?.name, 'song.mp3');
assert.equal(selectArchiveMediaFile([
  { name: 'movie.mkv', size: '1000' }, { name: 'movie.mp4', size: '1000' },
], 'movie')?.name, 'movie.mp4');
assert.equal(selectArchiveMediaFile([{ name: 'private.mp3', private: 'true', size: '1000' }], 'music'), null);
assert.equal(buildArchiveDownloadUrl('public-item', 'audio track.mp3'),
  'https://archive.org/download/public-item/audio%20track.mp3');
assert.equal(archiveMediaMimeType('track.mp3'), 'audio/mpeg');
assert.equal(archiveMediaMimeType('movie.mp4'), 'video/mp4');

const calls: string[] = [];
const fakeFetch: typeof fetch = async (input) => {
  const url = String(input); calls.push(url);
  if (url.includes('/advancedsearch.php')) return new Response(JSON.stringify({
    response: { docs: [
      { identifier: 'cc-track', title: 'Licensed Song', creator: 'Open Artist' },
      { identifier: 'nc-track', title: 'Noncommercial Song', creator: 'Other Artist' },
    ] },
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (url.endsWith('/metadata/cc-track')) return new Response(JSON.stringify({
    metadata: { title: 'Licensed Song', creator: 'Open Artist', licenseurl: 'https://creativecommons.org/licenses/by/4.0/' },
    files: [{ name: 'licensed-song.mp3', size: '123456', length: '183.5', source: 'original' }],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (url.endsWith('/metadata/nc-track')) return new Response(JSON.stringify({
    metadata: { title: 'Noncommercial Song', licenseurl: 'https://creativecommons.org/licenses/by-nc/4.0/' },
    files: [{ name: 'song.mp3', size: '12345', length: '180' }],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  return new Response('{}', { status: 404 });
};
const musicResults = await searchInternetArchiveMedia('Licensed Song', 'music', 6, fakeFetch);
assert.equal(musicResults.length, 1);
assert.equal(musicResults[0].sourceId, 'internet_archive');
assert.equal(musicResults[0].fullTrackAudioUrl, 'https://archive.org/download/cc-track/licensed-song.mp3');
assert.equal(musicResults[0].durationSec, 184);
assert.equal(musicResults[0].playableInApp, true);
assert.ok(calls.some((url) => url.includes('/advancedsearch.php')));
assert.ok(calls.some((url) => url.endsWith('/metadata/cc-track')));

const movieFetch: typeof fetch = async (input) => {
  const url = String(input);
  if (url.includes('/advancedsearch.php')) return new Response(JSON.stringify({
    response: { docs: [{ identifier: 'cc-film', title: 'Open Film' }] },
  }), { status: 200 });
  return new Response(JSON.stringify({
    metadata: { title: 'Open Film', licenseurl: 'https://creativecommons.org/publicdomain/mark/1.0/' },
    files: [{ name: 'open-film.mp4', size: '999999', format: 'MPEG4' }],
  }), { status: 200 });
};
const movieResults = await searchInternetArchiveMedia('Open Film', 'movie', 6, movieFetch);
assert.equal(movieResults.length, 1);
assert.equal(movieResults[0].directPlaybackUrl, 'https://archive.org/download/cc-film/open-film.mp4');
assert.equal(movieResults[0].mediaMimeType, 'video/mp4');
console.log('Internet Archive direct search, license verification and Media3 URL tests passed.');
