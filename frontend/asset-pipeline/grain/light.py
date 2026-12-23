import bpy, math


def sun(sc, elevation, azimuth, strength=1.0):
    """Morning sun and sky from the physical sky model: one light, as in the yard."""
    w = bpy.data.worlds.new("sky"); sc.world = w; w.use_nodes = True; nt = w.node_tree
    bg = nt.nodes["Background"]; s = nt.nodes.new("ShaderNodeTexSky")
    kinds = [i.identifier for i in s.bl_rna.properties["sky_type"].enum_items]
    s.sky_type = next(k for k in ("MULTIPLE_SCATTERING", "NISHITA", "SINGLE_SCATTERING") if k in kinds)
    s.sun_elevation = math.radians(elevation); s.sun_rotation = math.radians(azimuth); s.sun_size = math.radians(.9); s.sun_intensity = .55
    s.altitude = 20; s.air_density = 1.0
    for k in ("dust_density", "aerosol_density"):
        if hasattr(s, k): setattr(s, k, 1.6)
    nt.links.new(s.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = strength


def settings(sc, w, h, spp, exposure=-3.55):
    r = sc.render; r.engine = "CYCLES"; r.resolution_x, r.resolution_y, r.resolution_percentage = w, h, 100
    p = bpy.context.preferences.addons["cycles"].preferences; p.compute_device_type = "OPTIX"; p.get_devices()
    for d in p.devices: d.use = d.type == "OPTIX"
    c = sc.cycles; c.device = "GPU"; c.samples = spp; c.use_adaptive_sampling = True; c.adaptive_threshold = .02
    c.use_denoising = True; c.denoiser = "OPENIMAGEDENOISE"; c.denoising_use_gpu = True
    c.max_bounces = 8; c.sample_clamp_indirect = 8; c.blur_glossy = .4; r.use_persistent_data = True
    r.film_transparent = False; r.image_settings.file_format = "PNG"; r.image_settings.color_mode = "RGB"
    v = sc.view_settings; v.view_transform = "AgX"; v.look = "AgX - Medium High Contrast"; v.exposure = exposure
