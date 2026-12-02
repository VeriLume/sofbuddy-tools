using System;
using System.IO;
using System.Numerics;

using LibBSP;

namespace Decompiler
{
    /// <summary>
    /// Helper class containing methods for working with <see cref="TextureInfo"/> objects.
    /// </summary>
    public static class TexInfoExtensions
    {

        /// <summary>
        /// Converts a <see cref="TextureInfo"/> object from a BSP file into classic MAP texture parameters.
        /// </summary>
        /// <param name="texInfo">This <see cref="TextureInfo"/>.</param>
        /// <param name="worldPosition">The world coordinates of the entity using this <see cref="TextureInfo"/>. Usually <c>Vector3.zero</c>.</param>
        /// <param name="plane">The plane of the face using this <see cref="TextureInfo"/>.</param>
        /// <param name="referencePoint">A point on the face used to preserve its texture offset.</param>
        /// <returns>A <see cref="TextureInfo"/> object for use in MAP output.</returns>
        public static TextureInfo BSP2MAPTexInfo(this TextureInfo texInfo, Vector3 worldPosition, Plane plane, Vector3 referencePoint)
        {
            Vector3[] baseAxes = TextureInfo.TextureAxisFromPlane(plane);
            float orientation = AxialComponent(baseAxes[0]) * AxialComponent(baseAxes[1]);
            float normalLength = plane.Normal.Length();
            if (normalLength < 1e-8f)
            {
                throw new InvalidDataException("BSP face plane has a zero-length normal");
            }
            Vector3 normal = plane.Normal / normalLength;
            Vector3 baseU = baseAxes[0] - normal * Vector3.Dot(baseAxes[0], normal);
            Vector3 baseV = baseAxes[1] - normal * Vector3.Dot(baseAxes[1], normal);
            float uu = Vector3.Dot(baseU, baseU);
            float uv = Vector3.Dot(baseU, baseV);
            float vv = Vector3.Dot(baseV, baseV);
            float determinant = uu * vv - uv * uv;
            if (Math.Abs(determinant) < 1e-8f)
            {
                throw new InvalidDataException("BSP face plane cannot represent classic texture axes");
            }

            Vector3 tangentU = texInfo.UAxis - normal * Vector3.Dot(texInfo.UAxis, normal);
            Vector3 tangentV = texInfo.VAxis - normal * Vector3.Dot(texInfo.VAxis, normal);
            Vector2 u = ExpressInBaseAxes(tangentU, baseU, baseV, uu, uv, vv, determinant);
            Vector2 v = ExpressInBaseAxes(tangentV, baseU, baseV, uu, uv, vv, determinant);
            float u0 = u.X;
            float u1 = u.Y;
            float v0 = v.X;
            float v1 = v.Y;
            float uLength = (float)Math.Sqrt(u0 * u0 + u1 * u1);
            float vLengthRaw = (float)Math.Sqrt(v0 * v0 + v1 * v1);
            bool constantU = uLength < 1e-8f;
            bool constantV = vLengthRaw < 1e-8f;
            if (!constantU && !constantV)
            {
                float shear = (u0 * v0 + u1 * v1) / (uLength * vLengthRaw);
                if (Math.Abs(shear) > 0.001f)
                {
                    float perpendicularX = -v1 / vLengthRaw;
                    float perpendicularY = v0 / vLengthRaw;
                    if (u0 * perpendicularX + u1 * perpendicularY < 0)
                    {
                        perpendicularX = -perpendicularX;
                        perpendicularY = -perpendicularY;
                    }
                    float projectedLength = u0 * perpendicularX + u1 * perpendicularY;
                    u0 = perpendicularX * projectedLength;
                    u1 = perpendicularY * projectedLength;
                    uLength = Math.Abs(projectedLength);
                    constantU = uLength < 1e-8f;
                }
            }

            float rotation;
            if (!constantU)
            {
                rotation = (float)(Math.Atan2(orientation * u1, u0) * 180.0 / Math.PI);
            }
            else if (!constantV)
            {
                rotation = (float)(Math.Atan2(-orientation * v0, v1) * 180.0 / Math.PI);
            }
            else
            {
                rotation = 0;
            }
            float sin = (float)Math.Sin(rotation * Math.PI / 180.0);
            float cos = (float)Math.Cos(rotation * Math.PI / 180.0);
            float vLength = v0 * -orientation * sin + v1 * cos;

            const float constantAxisScale = 1e12f;
            float uScale = constantU ? constantAxisScale : 1.0f / uLength;
            float vScale = constantV || Math.Abs(vLength) < 1e-8f ? constantAxisScale : 1.0f / vLength;
            Vector3 uAxis = texInfo.UAxis.LengthSquared() < 1e-16f ? baseAxes[0] : Vector3.Normalize(texInfo.UAxis);
            Vector3 vAxis = texInfo.VAxis.LengthSquared() < 1e-16f ? baseAxes[1] : Vector3.Normalize(texInfo.VAxis);
            Vector3 mappedU = baseAxes[0] * u0 + baseAxes[1] * u1;
            Vector3 mappedV = baseAxes[0] * v0 + baseAxes[1] * v1;
            float uTranslation = float.IsNaN(texInfo.Translation.X) || float.IsInfinity(texInfo.Translation.X) ? 0 : texInfo.Translation.X;
            float vTranslation = float.IsNaN(texInfo.Translation.Y) || float.IsInfinity(texInfo.Translation.Y) ? 0 : texInfo.Translation.Y;
            float uTranslate = uTranslation + Vector3.Dot(texInfo.UAxis, referencePoint - worldPosition) - Vector3.Dot(mappedU, referencePoint);
            float vTranslate = vTranslation + Vector3.Dot(texInfo.VAxis, referencePoint - worldPosition) - Vector3.Dot(mappedV, referencePoint);
            return new TextureInfo(uAxis, vAxis, new Vector2(uTranslate, vTranslate), new Vector2(uScale, vScale), 0, -1, rotation);
        }

        private static Vector2 ExpressInBaseAxes(
            Vector3 vector,
            Vector3 baseU,
            Vector3 baseV,
            float uu,
            float uv,
            float vv,
            float determinant)
        {
            float u = Vector3.Dot(vector, baseU);
            float v = Vector3.Dot(vector, baseV);
            return new Vector2(
                (u * vv - v * uv) / determinant,
                (v * uu - u * uv) / determinant);
        }

        private static float AxialComponent(Vector3 axis)
        {
            if (Math.Abs(axis.X) > 0.5f) return Math.Sign(axis.X);
            if (Math.Abs(axis.Y) > 0.5f) return Math.Sign(axis.Y);
            if (Math.Abs(axis.Z) > 0.5f) return Math.Sign(axis.Z);
            throw new InvalidDataException("Texture base axis is not axial");
        }

        /// <summary>
        /// Validates this <see cref="TextureInfo"/>. This will replace any <c>infinity</c> or <c>NaN</c>
        /// values with valid values to use.
        /// </summary>
        /// <param name="texInfo">The <see cref="TextureInfo"/> to validate.</param>
        /// <param name="plane">The <see cref="Plane"/> of the surface this <see cref="TextureInfo"/> is applied to.</param>
        public static void Validate(this TextureInfo texInfo, Plane plane)
        {
            // Validate texture scaling
            if (float.IsInfinity(texInfo.scale.X) || float.IsNaN(texInfo.scale.X) || texInfo.scale.X == 0)
            {
                texInfo.scale = new Vector2(1, texInfo.scale.Y);
            }
            if (float.IsInfinity(texInfo.scale.Y) || float.IsNaN(texInfo.scale.Y) || texInfo.scale.Y == 0)
            {
                texInfo.scale = new Vector2(texInfo.scale.X, 1);
            }
            // Validate translations
            if (float.IsInfinity(texInfo.Translation.X) || float.IsNaN(texInfo.Translation.X))
            {
                texInfo.Translation = new Vector2(0, texInfo.Translation.Y);
            }
            if (float.IsInfinity(texInfo.Translation.Y) || float.IsNaN(texInfo.Translation.Y))
            {
                texInfo.Translation = new Vector2(texInfo.Translation.X, 0);
            }
            // Validate axis components
            if (float.IsInfinity(texInfo.UAxis.X) || float.IsNaN(texInfo.UAxis.X) || float.IsInfinity(texInfo.UAxis.Y) || float.IsNaN(texInfo.UAxis.Y) || float.IsInfinity(texInfo.UAxis.Z) || float.IsNaN(texInfo.UAxis.Z) || texInfo.UAxis == Vector3.Zero)
            {
                texInfo.UAxis = TextureInfo.TextureAxisFromPlane(plane)[0];
            }
            if (float.IsInfinity(texInfo.VAxis.X) || float.IsNaN(texInfo.VAxis.X) || float.IsInfinity(texInfo.VAxis.Y) || float.IsNaN(texInfo.VAxis.Y) || float.IsInfinity(texInfo.VAxis.Z) || float.IsNaN(texInfo.VAxis.Z) || texInfo.VAxis == Vector3.Zero)
            {
                texInfo.VAxis = TextureInfo.TextureAxisFromPlane(plane)[1];
            }
            // Validate axes relative to plane ("Texture axis perpendicular to face")
            if (Math.Abs(Vector3.Dot(Vector3.Cross(texInfo.UAxis, texInfo.VAxis), plane.Normal)) < 0.01)
            {
                Vector3[] newAxes = TextureInfo.TextureAxisFromPlane(plane);
                texInfo.UAxis = newAxes[0];
                texInfo.VAxis = newAxes[1];
            }
        }

    }
}
