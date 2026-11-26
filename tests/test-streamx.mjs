import assert from 'node:assert';
import { AnimeMetadataService } from '../src/core/animeMetadata.js';
import { MovieMetadataService } from '../src/core/movieMetadata.js';
import { MegaPlayScraper } from '../src/core/megaPlayScraper.js';
import { CloudStreamProvider } from '../src/core/cloudstreamProvider.js';

async function runTests() {
  console.log('🧪 [TEST 1] Verifying Anime Metadata Service (Isekai Pipeline)...');
  const animeService = AnimeMetadataService.getInstance();
  const animeHero = await animeService.getHeroCarousel();
  assert(animeHero.length > 0, 'Anime hero carousel must return items');
  console.log(`   ✓ Retrieved ${animeHero.length} anime hero items: "${animeHero[0].title}"`);

  console.log('\n🧪 [TEST 2] Verifying Movie Metadata Service (Flixta Pipeline)...');
  const movieService = MovieMetadataService.getInstance();
  const movieHero = await movieService.getHeroCarousel();
  assert(movieHero.length > 0, 'Movie hero carousel must return items');
  console.log(`   ✓ Retrieved ${movieHero.length} movie hero items: "${movieHero[0].title}"`);

  console.log('\n🧪 [TEST 3] Verifying Strict Non-Anime Filter in Movie Section...');
  const trendingMovies = await movieService.getTrendingNow();
  for (const item of trendingMovies) {
    const isAnime = item.genres?.includes('Animation') && (item.originalTitle?.match(/[\u3000-\u303f\u3040-\u309f\u30a0-\u30ff]/) || false);
    assert(!isAnime, `Movie section must never contain Japanese anime: ${item.title}`);
  }
  console.log(`   ✓ Checked ${trendingMovies.length} trending items: ZERO anime found in movie/show section!`);

  console.log('\n🧪 [TEST 4] Verifying Anime Tatakai MegaPlay Scraper (Sub & Dub)...');
  const megaPlay = MegaPlayScraper.getInstance();
  const subStream = await megaPlay.getStream(16498, 1, 'sub');
  assert(subStream.success, 'MegaPlay Sub stream resolution should be successful');
  console.log(`   ✓ MegaPlay Sub stream: provider="${subStream.provider}", sources=${subStream.sources.length}`);

  const dubStream = await megaPlay.getStream(16498, 1, 'dub');
  assert(dubStream.success, 'MegaPlay Dub stream resolution should be successful');
  console.log(`   ✓ MegaPlay Dub stream: provider="${dubStream.provider}", audioKind="${dubStream.sources[0]?.audioKind}"`);

  console.log('\n🧪 [TEST 5] Verifying Movie CloudStream Provider (CNC.json)...');
  const csProvider = CloudStreamProvider.getInstance();
  assert(csProvider.getRepoUrl().includes('CNC.json'), 'Default repo URL must be CNC.json');
  const plugins = await csProvider.loadRepository();
  assert(plugins.length > 0, 'Must load CloudStream plugins from repository');
  console.log(`   ✓ CloudStream repo parsed: ${plugins.length} movie/series plugins ready`);

  const movieStream = await csProvider.resolveStream(movieHero[0]);
  assert(movieStream.success, 'CloudStream movie stream should be resolved');
  console.log(`   ✓ Resolved stream for "${movieHero[0].title}": sources=${movieStream.sources.length}`);

  console.log('\n🎉 ALL 5 TEST SUITES PASSED CLEANLY!');
}

runTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
