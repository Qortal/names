import { describe, expect, it } from 'vitest';
import {
  auctionFromForm,
  defaultAuctionValues,
  endAfterDays,
  fromLocalInput,
  toLocalInput,
} from './auctionForm';

const HOUR = 3_600_000;
const NOW = new Date(2026, 11, 19, 10, 17).getTime();

describe('the auction form', () => {
  it('starts a week out, to the hour, with late bids adding five minutes', () => {
    const values = defaultAuctionValues(NOW);
    expect(values).toEqual({
      startingBid: '',
      end: '2026-12-26T11:00',
      reserve: '',
      buyNow: '',
      extendMinutes: '5',
    });
    expect(endAfterDays(NOW, 1)).toBe('2026-12-20T11:00');
    expect(fromLocalInput(toLocalInput(NOW))).toBe(
      Math.floor(NOW / 60_000) * 60_000
    );
    expect(fromLocalInput('')).toBeNaN();
  });

  it('takes amounts as typed, and none it would have to guess', () => {
    const form = { ...defaultAuctionValues(NOW), startingBid: '1,5' };
    expect(auctionFromForm(form, NOW)).toMatchObject({
      terms: { startingBid: 1.5 },
    });
    expect(auctionFromForm({ ...form, startingBid: '1,000' }, NOW)).toEqual({
      problem: 'starting_bid_amount',
    });
    expect(auctionFromForm({ ...form, reserve: '2,500' }, NOW)).toEqual({
      problem: 'reserve_amount',
    });
    expect(auctionFromForm({ ...form, buyNow: '1.000,50' }, NOW)).toEqual({
      problem: 'buy_now_amount',
    });
  });

  it('takes no price that Hub cuts off, but any reserve', () => {
    const form = { ...defaultAuctionValues(NOW), startingBid: '5' };
    expect(auctionFromForm({ ...form, startingBid: '5.1' }, NOW)).toEqual({
      problem: 'starting_bid_amount',
    });
    expect(auctionFromForm({ ...form, buyNow: '8.2' }, NOW)).toEqual({
      problem: 'buy_now_amount',
    });
    expect(auctionFromForm({ ...form, reserve: '8.2' }, NOW)).toMatchObject({
      terms: { reserve: 8.2 },
    });
  });

  it('gives terms opening now, or what is wrong with them', () => {
    const form = { ...defaultAuctionValues(NOW), startingBid: '10' };
    expect(auctionFromForm(form, NOW)).toEqual({
      terms: {
        v: 1,
        start: NOW,
        end: fromLocalInput(form.end),
        startingBid: 10,
        extendMinutes: 5,
      },
    });
    expect(
      auctionFromForm({ ...form, reserve: '20', buyNow: '50' }, NOW)
    ).toMatchObject({ terms: { reserve: 20, buyNow: 50 } });
    expect(auctionFromForm({ ...form, startingBid: '' }, NOW)).toEqual({
      problem: 'starting_bid',
    });
    expect(auctionFromForm({ ...form, end: '' }, NOW)).toEqual({
      problem: 'end_missing',
    });
    expect(auctionFromForm({ ...form, reserve: '0' }, NOW)).toEqual({
      problem: 'reserve_amount',
    });
    expect(auctionFromForm({ ...form, buyNow: '5' }, NOW)).toEqual({
      problem: 'buy_now_low',
    });
    expect(
      auctionFromForm({ ...form, end: toLocalInput(NOW - HOUR) }, NOW)
    ).toEqual({ problem: 'end_before_start' });
    expect(
      auctionFromForm({ ...form, end: endAfterDays(NOW, 61) }, NOW)
    ).toEqual({ problem: 'too_long' });
  });
});
