import jwt from "jsonwebtoken";
import { loadUserContext } from "../utils/userContext.js";

/**
 * Verify JWT bearer token and attach fresh user context (id, admin flag, donor profile, org memberships).
 */
export async function requireAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || "";
    if (!authHeader.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    if (!process.env.JWT_SECRET) {
      throw new Error("JWT_SECRET is not configured.");
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const user = await loadUserContext(decoded.id);

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired session.",
      });
    }

    if (!user.is_active) {
      return res.status(403).json({
        success: false,
        message: "Your account is suspended. Contact an administrator.",
      });
    }

    req.user = user;
    return next();
  } catch (err) {
    if (err.name === "JsonWebTokenError" || err.name === "TokenExpiredError") {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired token.",
      });
    }
    return next(err);
  }
}

/**
 * Require platform administrator privileges.
 */
export function requireAdmin(req, res, next) {
  if (!req.user?.is_admin) {
    return res.status(403).json({
      success: false,
      message: "Administrator access required.",
    });
  }
  return next();
}

/**
 * Require active membership in a verified organization of the allowed types.
 * Resolves organizationId from params.orgId, body.organization_id, or query.organization_id when provided;
 * otherwise requires at least one verified membership matching allowedTypes.
 */
export function requireOrgMember(allowedTypes = []) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    const targetOrgId =
      req.params.orgId || req.body?.organization_id || req.query?.organization_id;

    const matchingOrgs = req.user.organizations.filter((org) => {
      const typeOk = allowedTypes.length === 0 || allowedTypes.includes(org.type);
      return typeOk && org.status === "verified";
    });

    if (targetOrgId) {
      const numericOrgId = Number(targetOrgId);
      const member = matchingOrgs.find((o) => o.id === numericOrgId);
      if (!member) {
        return res.status(403).json({
          success: false,
          message: "You do not have verified organization access for this resource.",
        });
      }
      req.orgMembership = member;
      return next();
    }

    if (matchingOrgs.length === 0) {
      return res.status(403).json({
        success: false,
        message: "Verified organization membership required.",
      });
    }

    req.orgMembership = matchingOrgs[0];
    return next();
  };
}
