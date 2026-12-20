import assert from 'node:assert/strict';
import test from 'node:test';
import { matchesOwnerPropertySearch } from './ownerPropertySearch.ts';

const SAMPLE_ASSIGNED = {
  propertyName: 'Palm Oasis Farmstay',
  propertyCode: 'POF',
  ownerName: 'Ahmed Al Mansoor',
};

const SAMPLE_UNASSIGNED = {
  propertyName: 'Desert Rose Villa',
  propertyCode: 'DRV',
  ownerName: null,
};

test('empty or whitespace query matches all candidates', () => {
  assert.equal(matchesOwnerPropertySearch(SAMPLE_ASSIGNED, ''), true);
  assert.equal(matchesOwnerPropertySearch(SAMPLE_ASSIGNED, '   '), true);
  assert.equal(matchesOwnerPropertySearch(SAMPLE_UNASSIGNED, ''), true);
});

test('matches by farm stay name case-insensitively', () => {
  assert.equal(matchesOwnerPropertySearch(SAMPLE_ASSIGNED, 'palm'), true);
  assert.equal(matchesOwnerPropertySearch(SAMPLE_ASSIGNED, 'OASIS'), true);
  assert.equal(matchesOwnerPropertySearch(SAMPLE_ASSIGNED, '  farmstay  '), true);
});

test('matches by owner name case-insensitively', () => {
  assert.equal(matchesOwnerPropertySearch(SAMPLE_ASSIGNED, 'ahmed'), true);
  assert.equal(matchesOwnerPropertySearch(SAMPLE_ASSIGNED, 'MANSOOR'), true);
  assert.equal(matchesOwnerPropertySearch(SAMPLE_UNASSIGNED, 'ahmed'), false);
});

test('matches by property code case-insensitively', () => {
  assert.equal(matchesOwnerPropertySearch(SAMPLE_ASSIGNED, 'pof'), true);
  assert.equal(matchesOwnerPropertySearch(SAMPLE_UNASSIGNED, 'DRV'), true);
  assert.equal(matchesOwnerPropertySearch(SAMPLE_UNASSIGNED, 'pof'), false);
});

test('handles missing property code and unassigned owner cleanly', () => {
  const minimal = {
    propertyName: 'Green Meadow',
    propertyCode: null,
    ownerName: null,
  };
  assert.equal(matchesOwnerPropertySearch(minimal, 'meadow'), true);
  assert.equal(matchesOwnerPropertySearch(minimal, 'unassigned'), false);
  assert.equal(matchesOwnerPropertySearch(minimal, 'xyz'), false);
});
