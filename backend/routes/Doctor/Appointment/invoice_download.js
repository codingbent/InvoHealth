const express = require("express");
const router = express.Router();
const Doc = require("../../../models/Doc");
const fetchuser = require("../../../middleware/fetchuser");
const requireSubscription = require("../../../middleware/requiresubscription");
const { getPricing } = require("../../../utils/pricingcache");

router.post(
    "/record_invoice_download",
    fetchuser,
    requireSubscription,
    async (req, res) => {
        try {
            const doctorId =
                req.user.role === "doctor" ? req.user.id : req.user.doctorId;

            if (!doctorId) {
                return res.status(401).json({
                    success: false,
                    error: "Unauthorized",
                });
            }

            const pricing = await getPricing();
            if (!pricing) {
                return res.status(500).json({
                    success: false,
                    error: "Pricing config unavailable",
                });
            }

            const plan =
                req.doctor?.subscription?.plan?.toLowerCase() || "starter";
            const planData = pricing[plan];

            if (!planData) {
                return res.status(400).json({
                    success: false,
                    error: "Invalid subscription plan",
                });
            }

            const baseLimit = planData.invoiceLimit ?? 0;
            const billingCycle =
                req.doctor?.subscription?.billingCycle || "monthly";
            const limit =
                baseLimit === -1
                    ? -1
                    : billingCycle === "yearly"
                      ? baseLimit * 12
                      : baseLimit;

            if (limit === 0) {
                return res.status(403).json({
                    success: false,
                    error: "Invoice download limit reached",
                });
            }

            const query = {
                _id: doctorId,
                ...(limit !== -1 && {
                    $or: [
                        { "usage.invoiceDownloads": { $lt: limit } },
                        { "usage.invoiceDownloads": { $exists: false } },
                        { "usage.invoiceDownloads": null },
                    ],
                }),
            };

            const updatedDoc = await Doc.findOneAndUpdate(
                query,
                { $inc: { "usage.invoiceDownloads": 1 } },
                { new: true },
            );

            if (!updatedDoc) {
                return res.status(403).json({
                    success: false,
                    error: "Invoice download limit reached",
                });
            }

            const used = updatedDoc.usage?.invoiceDownloads || 0;

            return res.json({
                success: true,
                invoices: {
                    used,
                    limit,
                    remaining:
                        limit === -1 ? -1 : Math.max(limit - used, 0),
                    isLimitReached: limit !== -1 && used >= limit,
                },
            });
        } catch (err) {
            console.error("record_invoice_download error:", err);
            return res.status(500).json({
                success: false,
                error: "Server error",
            });
        }
    },
);

module.exports = router;
