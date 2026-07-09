import {
  ZOHO_BASE_URI,
  ZOHO_ORG_ID,
  ZOHO_CLIENT_ID,
  ZOHO_CLIENT_SECRET,
  ZOHO_REFRESH_TOKEN,
  ZOHO_REDIRECT_URI,
  ZOHO_OAUTH_URI,
} from "../config/env";
import { getServiceLogger } from "../utils/createLogger";
import ErrorHandler from "../utils/errorHandler";
import { User } from "../models/v1/user.model";

const logger = getServiceLogger("zoho-service");

/**
 * Generate Zoho Books access token using refresh token
 * @returns Access token string
 */
export const generateZohoAccessToken = async (): Promise<string> => {
  try {
    const queryParams = new URLSearchParams({
      refresh_token: ZOHO_REFRESH_TOKEN,
      client_id: ZOHO_CLIENT_ID,
      client_secret: ZOHO_CLIENT_SECRET,
      redirect_uri: ZOHO_REDIRECT_URI,
      grant_type: "refresh_token",
    });

    const queryUri = `${ZOHO_OAUTH_URI}?${queryParams.toString()}`;

    const response = await fetch(queryUri, {
      method: "POST",
    });

    if (!response.ok) {
      const errorData = await response.text();
      logger.error(`Zoho auth failed: ${errorData}`);
      throw new Error("Failed to generate Zoho access token");
    }

    const data = await response.json();
    logger.info("Zoho access token generated successfully");
    return data.access_token;
  } catch (error) {
    logger.error("Failed to generate Zoho Access Token:", error);
    throw new ErrorHandler("Failed to authenticate with Zoho Books", 500);
  }
};

/**
 * Get all items from Zoho Books
 * @param token - Zoho access token
 * @returns Array of items
 */
export const getAllZohoItems = async (token: string): Promise<any[]> => {
  try {
    const uri = `${ZOHO_BASE_URI}/items?organization_id=${ZOHO_ORG_ID}`;

    const response = await fetch(uri, {
      headers: {
        Authorization: `Zoho-oauthtoken ${token}`,
        "Content-Type": "application/json",
      },
      method: "GET",
    });

    if (!response.ok) {
      throw new Error("Items could not be retrieved. Try again!");
    }

    const data = await response.json();
    logger.info(`Retrieved ${data.items?.length || 0} items from Zoho Books`);
    return data.items;
  } catch (error) {
    logger.error("Error getting Zoho items:", error);
    throw new ErrorHandler("Failed to retrieve items from Zoho Books", 500);
  }
};

/**
 * Get a specific item by name from Zoho Books
 * @param itemName - Name of the item to find
 * @returns Item object or null
 */
export const getZohoItemByName = async (itemName: string): Promise<any> => {
  try {
    const token = await generateZohoAccessToken();
    const items = await getAllZohoItems(token);

    const item = items.find((item: any) => item.name === itemName);

    if (!item) {
      logger.warn(`Item not found: ${itemName}`);
      return null;
    }

    logger.info(`Found item: ${itemName}`);
    return item;
  } catch (error) {
    logger.error(`Error finding item ${itemName}:`, error);
    throw error;
  }
};

/**
 * Create a contact in Zoho Books
 * @param payload - Contact data
 * @param token - Zoho access token
 * @returns Created contact data
 */
export const createZohoContact = async (
  payload: any,
  token: string,
): Promise<any> => {
  try {
    const uri = `${ZOHO_BASE_URI}/contacts?organization_id=${ZOHO_ORG_ID}`;

    const response = await fetch(uri, {
      headers: {
        Authorization: `Zoho-oauthtoken ${token}`,
        "Content-Type": "application/json",
      },
      method: "POST",
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorData = await response.json();
      logger.error(`Zoho contact creation failed: ${JSON.stringify(errorData)}`);
      throw new Error("Failed to create contact");
    }

    const data = await response.json();
    logger.info(`Created Zoho contact: ${data.contact?.contact_id}`);
    return data;
  } catch (error) {
    logger.error("Error creating Zoho contact:", error);
    throw new ErrorHandler("Failed to create Zoho contact", 500);
  }
};

/**
 * Get contact by email from Zoho Books
 * @param email - Email to search for
 * @param token - Zoho access token
 * @returns Contact object or null
 */
export const getZohoContactByEmail = async (
  email: string,
  token: string,
): Promise<any> => {
  try {
    const uri = `${ZOHO_BASE_URI}/contacts?organization_id=${ZOHO_ORG_ID}`;

    let allContacts: any[] = [];
    let page = 1;
    const perPage = 200;

    while (true) {
      const paginatedUri = `${uri}&page=${page}&per_page=${perPage}`;
      const response = await fetch(paginatedUri, {
        headers: {
          Authorization: `Zoho-oauthtoken ${token}`,
          "Content-Type": "application/json",
        },
        method: "GET",
      });

      if (!response.ok) {
        throw new Error("Contacts endpoint access failed");
      }

      const data = await response.json();
      allContacts = allContacts.concat(data?.contacts || []);

      if (!data?.contacts || data.contacts.length < perPage) {
        break;
      }

      page += 1;
    }

    const contact = allContacts.find((c: any) => c?.email === email);
    logger.info(`Contact lookup for ${email}: ${contact ? "found" : "not found"}`);
    return contact;
  } catch (error) {
    logger.error(`Error finding contact by email ${email}:`, error);
    throw error;
  }
};

/**
 * Create an invoice in Zoho Books
 * @param payload - Invoice data
 * @param token - Zoho access token
 * @returns Created invoice data
 */
export const createZohoInvoice = async (
  payload: any,
  token: string,
): Promise<any> => {
  try {
    const uri = `${ZOHO_BASE_URI}/invoices?send=false&ignore_auto_number_generation=false`;

    const response = await fetch(uri, {
      headers: {
        "X-com-zoho-invoice-organizationid": ZOHO_ORG_ID,
        Authorization: `Zoho-oauthtoken ${token}`,
        "Content-Type": "application/json",
      },
      method: "POST",
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorData = await response.json();
      logger.error(`Zoho invoice creation failed: ${JSON.stringify(errorData)}`);
      throw new Error("Failed to create invoice");
    }

    const data = await response.json();
    logger.info(`Created Zoho invoice: ${data.invoice?.invoice_id}`);
    return data;
  } catch (error) {
    logger.error("Error creating Zoho invoice:", error);
    throw new ErrorHandler("Failed to create Zoho invoice", 500);
  }
};

/**
 * Create a payment in Zoho Books
 * @param payload - Payment data
 * @param token - Zoho access token
 * @returns Created payment data
 */
export const createZohoPayment = async (
  payload: any,
  token: string,
): Promise<any> => {
  try {
    const uri = `${ZOHO_BASE_URI}/customerpayments?organization_id=${ZOHO_ORG_ID}`;

    const response = await fetch(uri, {
      headers: {
        "X-com-zoho-invoice-organizationid": ZOHO_ORG_ID,
        Authorization: `Zoho-oauthtoken ${token}`,
        "Content-Type": "application/json",
      },
      method: "POST",
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorData = await response.json();
      logger.error(`Zoho payment creation failed: ${JSON.stringify(errorData)}`);
      throw new Error("Failed to create payment");
    }

    const data = await response.json();
    logger.info(`Created Zoho payment: ${data.payment?.payment_id}`);
    return data;
  } catch (error) {
    logger.error("Error creating Zoho payment:", error);
    throw new ErrorHandler("Failed to create Zoho payment", 500);
  }
};

/**
 * Verify token and retrieve or create contact in Zoho Books
 * @param token - Zoho access token
 * @param email - User email
 * @param firstName - User first name
 * @param lastName - User last name
 * @param userId - User ID (for fetching phone number)
 * @returns Array containing contact and contact person
 */
export const verifyTokenAndRetrieveContact = async (
  token: string,
  email: string,
  firstName: string,
  lastName: string,
  userId: string,
): Promise<any[]> => {
  try {
    // Base URI for organization details
    const orgUri = `${ZOHO_BASE_URI}/organizations`;

    const queryOptions = {
      headers: {
        Authorization: `Zoho-oauthtoken ${token}`,
        "Content-Type": "application/json",
      },
      method: "GET",
    };

    // Make API call to fetch organization details (verify token)
    const orgResponse = await fetch(orgUri, queryOptions);

    if (!orgResponse.ok) {
      throw new Error("Token verification failed. Check permissions!");
    }

    // Base URI for contacts
    const contactsUri = `${ZOHO_BASE_URI}/contacts?organization_id=${ZOHO_ORG_ID}`;

    let allContacts: any[] = [];
    let page = 1;
    const perPage = 200;

    // Loop to handle pagination and fetch all contacts
    while (true) {
      const paginatedContactsUri = `${contactsUri}&page=${page}&per_page=${perPage}`;
      const contactsResponse = await fetch(paginatedContactsUri, queryOptions);

      if (!contactsResponse.ok) {
        throw new Error("Contacts endpoint access failed. Check permissions!");
      }

      const contactsData = await contactsResponse.json();
      allContacts = allContacts.concat(contactsData?.contacts || []);

      // Check if there are more pages
      if (!contactsData?.contacts || contactsData.contacts.length < perPage) {
        break;
      }

      page += 1;
    }

    let contact = allContacts.find((c: any) => c?.email === email);

    // If contact not found, create a new one
    if (!contact) {
      const user = await User.findByPk(userId);

      const contactInfo = {
        contact_type: "customer",
        contact_name: `${firstName} ${lastName}`,
        tax_percentage: 10.0,
        currency_code: "AUD",
        currency_symbol: "$",
        payment_reminder: true,
        payment_terms: 30,
        payment_terms_label: "Net 30",
        notes: "Bank details to pay to right",
        contact_persons: [
          {
            first_name: firstName,
            last_name: lastName,
            email: email,
            phone: user?.phoneNumber || "",
            is_primary_contact: true,
          },
        ],
      };

      const contactData = await createZohoContact(contactInfo, token);
      contact = contactData?.contact;
    }

    // Get contact persons
    const contactPersonsURI = `${ZOHO_BASE_URI}/contacts/${contact.contact_id}/contactpersons?organization_id=${ZOHO_ORG_ID}`;

    const contactsPersonResponse = await fetch(contactPersonsURI, queryOptions);
    const contactPersonData = await contactsPersonResponse.json();
    const contactPerson = contactPersonData.contact_persons[0];

    logger.info(`Retrieved contact for ${email}: ${contact.contact_id}`);

    return [contact, contactPerson];
  } catch (error) {
    logger.error("Error verifying token or fetching contacts:", error);
    throw new ErrorHandler("Failed to verify token or retrieve contact", 500);
  }
};
