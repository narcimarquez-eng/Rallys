shader_type spatial;
render_mode cull_disabled, world_vertex_coords, diffuse_burley;
// Flores de cuneta: color por vértice, se mecen con las mismas rachas que la hierba y el coche las tumba
uniform float alcance = 45.0;
uniform float luz = 1.3;
uniform vec4 coche = vec4(0.0, -999.0, 0.0, 2.2);
uniform vec2 coche_z = vec2(0.0, 1.0);
varying vec3 color;
varying float alto_;
void vertex() {
	vec3 o = MODEL_MATRIX[3].xyz; float d = distance(CAMERA_POSITION_WORLD, o), az = fract(sin(dot(o.xz, vec2(12.9898, 78.233))) * 43758.5453);
	vec3 q = VERTEX - o; float t = clamp(q.y / 0.6, 0.0, 1.0), racha = 0.5 + 0.5 * sin(dot(o.xz, vec2(0.21, 0.13)) - TIME * 1.5);
	vec2 cae = (vec2(0.8, 0.55) * (0.05 + 0.16 * racha) + vec2(sin(TIME * 3.1 + az * 40.0), cos(TIME * 2.6 + az * 60.0)) * 0.05) * t;
	vec2 r = o.xz - coche.xz; float cz = dot(r, coche_z), cx = r.x * coche_z.y - r.y * coche_z.x;
	float pisa = (1.0 - smoothstep(0.75, 1.25, abs(cx))) * (1.0 - smoothstep(coche.w * 0.85, coche.w + 0.5, abs(cz))) * (1.0 - smoothstep(1.0, 2.0, abs(o.y - coche.y)));
	q.y *= mix(1.0, 0.18, pisa); q.xz += cae * q.y + normalize(r + vec2(0.001)) * pisa * t * 0.4;
	q *= 1.0 - smoothstep(0.82, 1.0, d / (alcance * mix(0.7, 1.0, az)));
	VERTEX = o + q; NORMAL = normalize(NORMAL + vec3(0.0, 0.9, 0.0));
	highp float e = CUSTOM0.w; vec3 v = vec3(floor(e / 65536.0), floor(mod(e, 65536.0) / 256.0), mod(e, 256.0)) / 255.0; color = pow(v, vec3(2.2)) * luz * mix(0.85, 1.15, az); alto_ = t;
}
void fragment() { ALBEDO = color; ROUGHNESS = 0.8; SPECULAR = 0.1; BACKLIGHT = color * 0.35 * alto_; }
