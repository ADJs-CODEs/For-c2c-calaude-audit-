/**
 * Currency Helper Utility
 * Handles currency code lookup based on country and conversion to AUD (base currency)
 * Uses live exchange rates from external API with fallback to cached rates
 */

import { getServiceLogger } from "./createLogger";

const logger = getServiceLogger("currency-helper");

// API configuration for exchange rates
const EXCHANGE_RATE_API_BASE_URL = "https://api.exchangerate-api.com/v4/latest";
const BACKUP_API_URL = "https://open.er-api.com/v6/latest";

// Cache for exchange rates
interface ExchangeRateCache {
  rates: Record<string, number>;
  lastUpdated: Date | null;
  ttlMinutes: number;
}

const rateCache: ExchangeRateCache = {
  rates: {},
  lastUpdated: null,
  ttlMinutes: 60, // Cache for 1 hour
};

// Country to currency code mapping
const countryToCurrency: Record<string, string> = {
  // Africa
  Nigeria: "NGN",
  Ghana: "GHS",
  Kenya: "KES",
  SouthAfrica: "ZAR",
  Egypt: "EGP",
  Morocco: "MAD",
  Tanzania: "TZS",
  Uganda: "UGX",
  Ethiopia: "ETB",
  Rwanda: "RWF",

  // Asia
  China: "CNY",
  Japan: "JPY",
  India: "INR",
  Singapore: "SGD",
  Malaysia: "MYR",
  Thailand: "THB",
  Philippines: "PHP",
  Indonesia: "IDR",
  Vietnam: "VND",
  Pakistan: "PKR",
  Bangladesh: "BDT",
  SriLanka: "LKR",
  Nepal: "NPR",

  // Middle East
  "United Arab Emirates": "AED",
  UAE: "AED",
  SaudiArabia: "SAR",
  Qatar: "QAR",
  Kuwait: "KWD",
  Bahrain: "BHD",
  Oman: "OMR",
  Israel: "ILS",

  // Europe
  "United Kingdom": "GBP",
  UK: "GBP",
  Germany: "EUR",
  France: "EUR",
  Italy: "EUR",
  Spain: "EUR",
  Netherlands: "EUR",
  Belgium: "EUR",
  Austria: "EUR",
  Portugal: "EUR",
  Ireland: "EUR",
  Greece: "EUR",
  Poland: "PLN",
  Sweden: "SEK",
  Norway: "NOK",
  Denmark: "DKK",
  Switzerland: "CHF",
  Russia: "RUB",
  Turkey: "TRY",

  // North America
  "United States": "USD",
  USA: "USD",
  Canada: "CAD",
  Mexico: "MXN",

  // South America
  Brazil: "BRL",
 阿根廷: "ARS",
  Chile: "CLP",
  Colombia: "COP",
  Peru: "PEN",

  // Oceania
  Australia: "AUD",
  "New Zealand": "NZD",
  Fiji: "FJD",

  // Common variations
  England: "GBP",
  Britain: "GBP",
  America: "USD",
};

// Fallback exchange rates to AUD (used when API is unavailable)
const fallbackRatesToAUD: Record<string, number> = {
  AUD: 1.0,
  USD: 1.53,
  GBP: 1.94,
  EUR: 1.66,
  NGN: 0.001,
  GHS: 0.1,
  KES: 0.012,
  ZAR: 0.085,
  CAD: 1.13,
  NZD: 0.93,
  INR: 0.018,
  CNY: 0.21,
  JPY: 0.01,
  SGD: 1.14,
  HKD: 0.2,
  AED: 0.42,
  SAR: 0.41,
  CHF: 1.73,
  SEK: 0.15,
  NOK: 0.14,
  DKK: 0.22,
  PLN: 0.39,
  PHP: 0.027,
  MYR: 0.34,
  THB: 0.043,
  IDR: 0.000097,
  VND: 0.000061,
  BDT: 0.014,
  PKR: 0.0055,
  EGP: 0.031,
  MAD: 0.15,
  TZS: 0.0006,
  UGX: 0.0004,
  ETB: 0.012,
  RWF: 0.0011,
  QAR: 0.42,
  KWD: 5.0,
  BHD: 4.07,
  OMR: 3.98,
  ILS: 0.42,
  RUB: 0.016,
  TRY: 0.042,
  BRL: 0.31,
   ARS: 0.0017,
  CLP: 0.0016,
  COP: 0.00038,
  PEN: 0.4,
  MXN: 0.09,
  FJD: 0.67,
  LKR: 0.0047,
  NPR: 0.0093,
};

export interface LocationCurrencyInfo {
  currencyCode: string;
  exchangeRateToAUD: number;
  multiplier: string;
  source: "live" | "cached" | "fallback";
}

/**
 * Check if cache is still valid
 */
const isCacheValid = (): boolean => {
  if (!rateCache.lastUpdated) {
    logger.debug("Cache is empty, need to fetch fresh rates");
    return false;
  }

  const now = new Date();
  const cacheAge = now.getTime() - rateCache.lastUpdated.getTime();
  const maxAge = rateCache.ttlMinutes * 60 * 1000;

  const isValid = cacheAge < maxAge;
  logger.debug(
    `Cache age: ${Math.round(cacheAge / 60000)} minutes, valid: ${isValid}`,
  );

  return isValid;
};

/**
 * Fetch live exchange rates from external API
 * @returns Promise with exchange rates or null if failed
 */
const fetchLiveExchangeRates = async (): Promise<Record<string, number> | null> => {
  logger.info("Fetching live exchange rates from external API...");

  try {
    // Try primary API (exchangerate-api.com)
    const response = await fetch(`${EXCHANGE_RATE_API_BASE_URL}/AUD`);

    if (!response.ok) {
      logger.warn(
        `Primary API failed with status: ${response.status}, trying backup API...`,
      );

      // Try backup API
      const backupResponse = await fetch(`${BACKUP_API_URL}/AUD`);

      if (!backupResponse.ok) {
        logger.error(
          `Backup API also failed with status: ${backupResponse.status}`,
        );
        return null;
      }

      const backupData = await backupResponse.json();

      if (backupData.rates) {
        logger.info("Successfully fetched rates from backup API");
        return backupData.rates;
      }

      logger.error("Backup API response missing rates data");
      return null;
    }

    const data = await response.json();

    if (data.rates) {
      logger.info("Successfully fetched live exchange rates from primary API");
      return data.rates;
    }

    logger.error("Primary API response missing rates data");
    return null;
  } catch (error: any) {
    logger.error(`Failed to fetch live exchange rates: ${error.message}`);
    return null;
  }
};

/**
 * Get exchange rates (live, cached, or fallback)
 * @returns Exchange rates object
 */
const getExchangeRates = async (): Promise<Record<string, number>> => {
  // Check if cache is valid
  if (isCacheValid() && Object.keys(rateCache.rates).length > 0) {
    logger.info("Using cached exchange rates");
    return rateCache.rates;
  }

  // Try to fetch live rates
  const liveRates = await fetchLiveExchangeRates();

  if (liveRates) {
    // Update cache
    rateCache.rates = liveRates;
    rateCache.lastUpdated = new Date();
    logger.info(
      `Updated exchange rate cache with ${Object.keys(liveRates).length} currencies`,
    );
    return liveRates;
  }

  // Use fallback rates if API fails
  logger.warn("Using fallback exchange rates due to API failure");
  return fallbackRatesToAUD;
};

/**
 * Get currency code based on country name
 * @param country - The country name
 * @returns The currency code or null if not found
 */
export const getCurrencyCodeByCountry = (country: string): string | null => {
  logger.debug(`Looking up currency code for country: ${country}`);

  if (!country) {
    logger.warn("Empty country provided, defaulting to USD");
    return "USD";
  }

  // Normalize country name by removing spaces and converting to lowercase for matching
  const normalizedCountry = country.trim().replace(/\s+/g, "").toLowerCase();

  // Try direct match first
  for (const [countryName, currency] of Object.entries(countryToCurrency)) {
    if (countryName.toLowerCase().replace(/\s+/g, "") === normalizedCountry) {
      logger.info(`Found currency code ${currency} for country ${country}`);
      return currency;
    }
  }

  // Try partial match
  for (const [countryName, currency] of Object.entries(countryToCurrency)) {
    if (
      countryName.toLowerCase().includes(normalizedCountry) ||
      normalizedCountry.includes(countryName.toLowerCase())
    ) {
      logger.info(
        `Found currency code ${currency} for country ${country} (partial match)`,
      );
      return currency;
    }
  }

  // Default to USD if country not found
  logger.warn(
    `Country "${country}" not found in mapping, defaulting to USD`,
  );
  return "USD";
};

/**
 * Get exchange rate to AUD for a given currency (async version with live rates)
 * @param currencyCode - The currency code (e.g., USD, GBP, EUR)
 * @returns Promise resolving to exchange rate info
 */
export const getExchangeRateToAUDAsync = async (
  currencyCode: string,
): Promise<{ rate: number; source: "live" | "cached" | "fallback" }> => {
  logger.debug(`Getting exchange rate for currency: ${currencyCode}`);

  if (!currencyCode) {
    logger.warn("Empty currency code provided, using fallback rate of 1.0");
    return { rate: 1.0, source: "fallback" };
  }

  const upperCode = currencyCode.toUpperCase();

  // If AUD, return 1.0 immediately
  if (upperCode === "AUD") {
    logger.debug("Currency is AUD, returning rate of 1.0");
    return { rate: 1.0, source: "live" };
  }

  const rates = await getExchangeRates();
  const rate = rates[upperCode];

  if (rate !== undefined) {
    // Determine source
    let source: "live" | "cached" | "fallback" = "fallback";
    if (rateCache.lastUpdated && isCacheValid()) {
      source = "cached";
    } else if (Object.keys(rateCache.rates).length > 0) {
      source = "live";
    }

    logger.info(
      `Exchange rate for ${upperCode} to AUD: ${rate} (source: ${source})`,
    );
    return { rate, source };
  }

  // Use fallback if rate not found
  const fallbackRate = fallbackRatesToAUD[upperCode];
  if (fallbackRate !== undefined) {
    logger.warn(
      `Rate for ${upperCode} not found in live/cached rates, using fallback: ${fallbackRate}`,
    );
    return { rate: fallbackRate, source: "fallback" };
  }

  logger.error(
    `Exchange rate not found for currency: ${upperCode}, using 1.0 as default`,
  );
  return { rate: 1.0, source: "fallback" };
};

/**
 * Convert an amount from a given currency to AUD (async with live rates)
 * @param amount - The amount to convert
 * @param fromCurrency - The source currency code
 * @returns Promise resolving to converted amount or null if failed
 */
export const convertToAUDAsync = async (
  amount: number,
  fromCurrency: string,
): Promise<{ convertedAmount: number; source: "live" | "cached" | "fallback" } | null> => {
  logger.info(`Converting ${amount} ${fromCurrency} to AUD`);

  if (amount === undefined || amount === null || isNaN(amount)) {
    logger.error(`Invalid amount provided: ${amount}`);
    return null;
  }

  const { rate, source } = await getExchangeRateToAUDAsync(fromCurrency);

  if (rate === null) {
    logger.error(`Could not get exchange rate for ${fromCurrency}`);
    return null;
  }

  const convertedAmount = amount * rate;
  logger.info(
    `Converted ${amount} ${fromCurrency} to ${convertedAmount.toFixed(2)} AUD (rate: ${rate}, source: ${source})`,
  );

  return { convertedAmount, source };
};

/**
 * Get complete location currency information for a user (async with live rates)
 * @param country - The user's country
 * @returns Promise resolving to LocationCurrencyInfo object
 */
export const getLocationCurrencyInfoAsync = async (
  country: string,
): Promise<LocationCurrencyInfo> => {
  logger.info(`Getting location currency info for country: ${country}`);
  
  // 🔥 FIX: FORCE AUD PRICES - ALWAYS RETURN AUD WITH MULTIPLIER 1
  // This ensures all users see prices in AUD regardless of their country
  const FORCE_AUD = true;
  
  if (FORCE_AUD) {
    logger.info("FORCE_AUD enabled - returning AUD regardless of country");
    return {
      currencyCode: "AUD",
      exchangeRateToAUD: 1.0,
      multiplier: "1.000000",
      source: "live",
    };
  }

  // Original code (kept for reference but won't run when FORCE_AUD = true)
  const currencyCode = getCurrencyCodeByCountry(country) || "USD";
  const { rate, source } = await getExchangeRateToAUDAsync(currencyCode);

  // Store multiplier as a string for precision
  const multiplier = rate.toFixed(6);

  logger.info(
    `Location currency info for ${country}: currency=${currencyCode}, rate=${rate}, multiplier=${multiplier}, source=${source}`,
  );

  return {
    currencyCode,
    exchangeRateToAUD: rate,
    multiplier,
    source,
  };
};

/**
 * Synchronous version using fallback rates (for backwards compatibility)
 * @deprecated Use getLocationCurrencyInfoAsync for live rates
 */
export const getLocationCurrencyInfo = (country: string): LocationCurrencyInfo => {
  logger.warn(
    "Using deprecated synchronous getLocationCurrencyInfo - falling back to static rates",
  );

  // 🔥 FIX: FORCE AUD PRICES FOR SYNC VERSION TOO
  const FORCE_AUD = true;
  
  if (FORCE_AUD) {
    logger.info("FORCE_AUD enabled (sync) - returning AUD regardless of country");
    return {
      currencyCode: "AUD",
      exchangeRateToAUD: 1.0,
      multiplier: "1.000000",
      source: "live",
    };
  }

  const currencyCode = getCurrencyCodeByCountry(country) || "USD";
  const rate = fallbackRatesToAUD[currencyCode] || 1.0;
  const multiplier = rate.toFixed(6);

  return {
    currencyCode,
    exchangeRateToAUD: rate,
    multiplier,
    source: "fallback",
  };
};

/**
 * Format currency amount with currency code
 * @param amount - The amount to format
 * @param currencyCode - The currency code
 * @returns Formatted currency string
 */
export const formatCurrency = (
  amount: number,
  currencyCode: string,
): string => {
  const formatted = `${currencyCode} ${amount.toFixed(2)}`;
  logger.debug(`Formatted currency: ${formatted}`);
  return formatted;
};

/**
 * Format AUD amount
 * @param amount - The amount in AUD
 * @returns Formatted AUD string
 */
export const formatAUD = (amount: number): string => {
  const formatted = `AUD ${amount.toFixed(2)}`;
  logger.debug(`Formatted AUD: ${formatted}`);
  return formatted;
};

/**
 * Force refresh exchange rate cache
 * Useful for admin operations or scheduled updates
 */
export const refreshExchangeRates = async (): Promise<boolean> => {
  logger.info("Force refreshing exchange rates...");

  const liveRates = await fetchLiveExchangeRates();

  if (liveRates) {
    rateCache.rates = liveRates;
    rateCache.lastUpdated = new Date();
    logger.info("Exchange rate cache refreshed successfully");
    return true;
  }

  logger.error("Failed to refresh exchange rate cache");
  return false;
};

/**
 * Get cache status information
 */
export const getCacheStatus = (): {
  lastUpdated: Date | null;
  ageMinutes: number | null;
  isValid: boolean;
  currencyCount: number;
} => {
  const ageMinutes = rateCache.lastUpdated
    ? Math.round(
        (new Date().getTime() - rateCache.lastUpdated.getTime()) / 60000,
      )
    : null;

  const status = {
    lastUpdated: rateCache.lastUpdated,
    ageMinutes,
    isValid: isCacheValid(),
    currencyCount: Object.keys(rateCache.rates).length,
  };

  logger.debug(`Cache status: ${JSON.stringify(status)}`);
  return status;
};