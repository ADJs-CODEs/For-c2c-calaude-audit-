import swaggerJsdoc from "swagger-jsdoc";

const options: swaggerJsdoc.Options = {
  definition: {
    openapi: "3.0.3",
    info: {
      title: "C2C Customer Backend API",
      version: "1.0.0",
      description:
        "API documentation for C2C (CV2CAREER) Customer Backend Server.",
      contact: {
        name: "C2C Support",
        email: "support@c2c.com",
      },
    },
    servers: [
      { url: "https://rat.customer.cvtocareer.com/api", description: "Current server" },
      { url: "http://localhost:50001/api", description: "Local development" },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "JWT",
        },
        cookieAuth: {
          type: "apiKey",
          in: "cookie",
          name: "accessToken",
        },
      },
      schemas: {
        User: {
          type: "object",
          properties: {
            id: { type: "string" },
            email: { type: "string", format: "email" },
            firstName: { type: "string" },
            lastName: { type: "string" },
            role: { type: "string" },
            isEmailVerified: { type: "boolean" },
          },
        },
        SuccessResponse: {
          type: "object",
          properties: {
            success: { type: "boolean" },
            message: { type: "string" },
            statusCode: { type: "integer" },
            data: { type: "object" },
          },
        },
        ErrorResponse: {
          type: "object",
          properties: {
            success: { type: "boolean" },
            message: { type: "string" },
            statusCode: { type: "integer" },
          },
        },
      },
    },
  },
  apis: [
    "./src/docs/*.yaml",
    "./src/routes/v1/*.ts",
  ],
};

export const swaggerSpec = swaggerJsdoc(options);