import fs from "fs/promises";
import path from "path";

export interface ContactFormData {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  subject: string;
  message: string;
  company?: string;
}

export interface ContactRecord extends ContactFormData {
  id: string;
  createdAt: Date;
  updatedAt: Date;
}

class ContactStorage {
  private contacts: ContactRecord[] = [];
  private storageFile = path.join(process.cwd(), "data", "contacts.json");

  constructor() {
    this.initializeStorage();
  }

  private async initializeStorage() {
    try {
      await fs.mkdir(path.dirname(this.storageFile), { recursive: true });
      const data = await fs.readFile(this.storageFile, "utf-8");
      this.contacts = JSON.parse(data).map((contact: any) => ({
        ...contact,
        createdAt: new Date(contact.createdAt),
        updatedAt: new Date(contact.updatedAt),
      }));
    } catch {
      this.contacts = [];
    }
  }

  private async saveToFile(): Promise<void> {
    await fs.writeFile(
      this.storageFile,
      JSON.stringify(this.contacts, null, 2),
    );
  }

  async create(data: ContactFormData): Promise<ContactRecord> {
    const contact: ContactRecord = {
      ...data,
      id: Math.random().toString(36).substr(2, 9),
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    this.contacts.push(contact);
    await this.saveToFile();
    return contact;
  }

  async findAll(): Promise<ContactRecord[]> {
    return this.contacts.sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
    );
  }

  async findById(id: string): Promise<ContactRecord | null> {
    return this.contacts.find((c) => c.id === id) || null;
  }

  async getStats() {
    const today = new Date();
    const weekAgo = new Date();
    weekAgo.setDate(weekAgo.getDate() - 7);
    return {
      total: this.contacts.length,
      today: this.contacts.filter(
        (c) => c.createdAt.toDateString() === today.toDateString(),
      ).length,
      thisWeek: this.contacts.filter((c) => c.createdAt >= weekAgo).length,
    };
  }
}

export const contactStorage = new ContactStorage();
