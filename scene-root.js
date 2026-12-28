import {SceneNode} from "./scene-node.js";
import {Grid2} from "./meshes/grid2.js";
import {Color} from "./math/color.js";
import {Axes} from "./composite-meshes/axes.js";
import {Camera} from "./camera.js";
import {Mat4} from "./math/mat4.js";
import {Vec3} from "./math/vec3.js";
import {PointLight} from "./lights/point-light.js";
import {SpotLight} from "./lights/spot-light.js";
import {AmbientLight} from "./lights/ambient-light.js";
import {
    cartesianToSpherical,
    clamp,
    clampTheta,
    degreesToRadians,
    radiansToDegrees,
    sphericalToCartesian
} from "./math/utils.js";
import {Box} from "./meshes/box.js";
import {Walls} from "./composite-meshes/walls.js";
import {Sphere} from "./meshes/sphere.js";

export class SceneRoot extends SceneNode {
    #activeCamera = null;
    #grid = null;
    #axes = null;
    #ground = null;
    #walls = null;
    #startTime = null; // time at the start of the game
    #previousTime = null; // time of previous frame
    #currentTime = null; // time of current frame
    #isPaused = false;
    #isStarted = false;
    #activationTime = null; // time when this scene was loaded
    #deltaTime = 0; // time since previous frame
    #elapsedTime = 0; // total delta time since since start of game
    #currentCameraMode = "editor";
    #keyTracker = {};
    // for first-person-embodied mode
    #cameraPitchNode = null;
    #cameraYawNode = null;
    #cameraTranslationNode = null;
    #rightShoulderJoint = null;
    #rightWristJoint = null;
    #neckJoint = null;
    #torsoJoint = null;
    #bodyNode = null;
    #untwistTimerId = null;

    constructor(props, gl) {
        super(props);

        const {
            gridVisible = true,
            axesVisible = true,
            groundVisible = false,
            wallsVisible = false,
            cameraMode = "editor", // options: editor, first-person, this is the in-game mode
            camera = null
        } = props;

        this.gridVisible = gridVisible;
        this.axesVisible = axesVisible;
        this.groundVisible = groundVisible;
        this.wallsVisible = wallsVisible;

        // what is camera mode?
        // camera mode is how the controls for the camera work
        // editor mode:
            // hold left mouse button and drag mouse to rotate camera around sphere
            // hold right mouse button and drag mouse to pan camera on local Y and X axis
            // scroll mouse wheel to zoom camera on local Z axis
        // first person mode:
            // drag mouse to change orientation of camera, don't translate camera
            // click AWS, or D to move some small amount forward, backward, left, or right on the xz plane or ground, relative to the camera's orientation
                // that means if the camera is at (1,1,1) with Z basis vector (1,1,1), then camera is looking at (0,0,0), so W will move forward on the xz plane diagonally to a new translation like (.9,1,.9), S would move back to (1,1,1), A and D will move the camera along its local X axis. W and S move the camera along a vector that you could obtain by taking the cross product of the local X axis and the world up vector.
            // hold AWS, or D to move continuously in some direction
                // we need to test if the key event listener fires repeatedly while held down, or if we need to track ourselves how long the key has been held down
            // AWSD movement could be done using single shot animations or by applying impulses to the camera
                // animation is easier, I think we should start with that, and then revisit this if/when we add jumping
            // the camera/player should be responsive to physics, including gravity, but for now let's not make it responsive to physics
            // the player should be able to walk on non flat surfaces, like uneven terrain, but we'll get to that later
            // we could move camera code here, but we don't want to make duplicate event listeners on the canvas and window, so let's leave the event listener setup at least in main.js, we could move the logic here though
            // mouse wheel scroll does nothing in this mode, holding mouse button does nothing yet in this mode

        // we may want to treat this as a desired camera mode but have a separate "active" camera mode private property, meaning for example that before the game starts, we may want the scene to be in editor camera mode, but during the game it's fps mode, but maybe when menus are pulled up its back to editor mode, or at least cursor mode.

        this.cameraMode = cameraMode;

        // if a scene is going to declare a camera, it should pass it directly
        this.#activeCamera = camera;
        if (this.#activeCamera) {
            this.addChild(this.#activeCamera);
        }

        this.gl = gl;

        if (this.gridVisible) {
            this.showGrid();
        }
        if (this.axesVisible) {
            this.showAxes();
        }
        if (this.groundVisible) {
            this.showGround();
        }
        if (this.wallsVisible) {
            this.showWalls();
        }
    }

    isSceneRoot() {
        return true;
    }

    isStarted() {
        return this.#isStarted;
    }

    isPaused() {
        return this.#isPaused;
    }

    getCurrentTime() {
        return this.#currentTime;
    }

    getStartTime() {
        return this.#startTime;
    }

    getActivationTime() {
        return this.#activationTime;
    }

    getDeltaTime() {
        return this.#deltaTime;
    }

    getElapsedTime() {
        return this.#elapsedTime;
    }

    getCameraMode() {
        return this.#currentCameraMode;
    }

    getKeyTracker() {
        return this.#keyTracker;
    }

    // this is called when this scene is set to be the active scene
    activate() {
        this.#activationTime = performance.now();
    }

    // this function means that the user was previously in edit mode, and now they are starting the game/simulation at t = 0
    // but it doesn't mean that this is the first render, the scene was already being rendered
    start() {
        if (!this.#isStarted) {
            this.#startTime = performance.now();
            this.#elapsedTime = 0;
            this.#isStarted = true;
            this.#isPaused = false;
            this.#currentCameraMode = this.cameraMode;
        }
    }

    // this means that we are in play mode, and the user wants to freeze the scene in place
    pause() {
        if (this.#isStarted && !this.#isPaused) {
            this.#isPaused = true;
            this.#currentCameraMode = "editor";
        }
    }

    resume() {
        if (this.#isStarted && this.#isPaused) {
            this.#isPaused = false;
            this.#currentCameraMode = this.cameraMode;
        }
    }

    // should probably reload the scene
    // meaning go through scene graph and make each node reset its transform and velocity back to the initial value
    reset() {
        this.#startTime = null;
        this.#isPaused = false;
        this.#isStarted = false;
        this.#currentCameraMode = "editor";

        this.resetMotionVariables();
    }

    // update time, then recursively integrate and animate scene graph
    // this is where we need to handle being started and paused
    // don't advance animations or integrate forward if not started or paused
    // except for the active camera, which so conveniently we have access to right here
    // camera doesn't need delta time or elapsed time
    updateSubtreeTransform() {
        this.#currentTime = performance.now();

        // advance game time forward
        if (this.#isStarted && !this.#isPaused) {
            if (this.#previousTime !== null) {
                this.#deltaTime = this.#currentTime - this.#previousTime;
                this.#elapsedTime += this.#deltaTime;

                // I would like for the exact time to be recorded once per scene per frame, here in the scene root, and for all nodes in the scene graph to step forward using the same delta
                // I do think however, that single shot animations should track their own elapsed time value
                // so each node with a single shot animation needs to receive the delta and increment its elapsed time
            }
        }

        this.#previousTime = this.#currentTime;

        if (this.#isStarted && !this.#isPaused) {
            // recurse down the scene graph, updating animations and integrating physics
            super.updateSubtreeTransform(this.#deltaTime, this.#elapsedTime);
            // handle awsd movement
            if (this.#currentCameraMode === "first-person" || this.#currentCameraMode === "first-person-embodied") {
                this.updateCameraPos();
            }
        } else {
            // just update the camera
            this.getActiveCamera().updateSubtreeTransform(this.#deltaTime, this.#elapsedTime);
        }
    }

    // this function moves the camera at a constant velocity in a direction given by which AWSD keys are currently pressed
    // we need to update this function to handle first-person-embodied mode, in addition to first-person mode
    // in first-person mode we directly translate this.#activeCamera
    // in first-person-embodied mode we translate this.#cameraTranslationNode
    // and I think we should move in the direction of this.#cameraYawNode, but ignore the direction of this.#cameraPitchNode
    // but we can still access camera dir using the camera node itself, that doesn't change
    // however we need to look at the camera node's world rotation matrix, not its local matrix

    // note: maybe we want to move in the direction that the base node is facing, rather than the camera, or maybe not
    updateCameraPos() {

        const keys = this.#keyTracker;

        const shiftDown = keys["ShiftLeft"]?.isPressed || keys["ShiftRight"]?.isPressed;

        // handle forward motion
        // check KeyW and KeyS, see which was pressed most recently
        const wDown = keys["KeyW"]?.isPressed;
        const sDown = keys["KeyS"]?.isPressed;
        const wDownTime = wDown ? keys["KeyW"].keyDownTime : -1;
        const sDownTime = sDown ? keys["KeyS"].keyDownTime : -1;

        let forwardDir = new Vec3;
        if (wDown || sDown) {
            // either are pressed so we will be moving forward or backward

            // we're going to be walking some amount along the Z axis
            const cameraDir = this.getActiveCamera().getWorldTransform().getRotationZ().flip();
            // but we're walking flat on the xz plane
            let walkDir = new Vec3({...cameraDir, y: 0}).normalize();

            if (sDown && sDownTime > wDownTime) {
                walkDir = walkDir.flip();
            }
            forwardDir = walkDir;
        }

        // similar logic for A and D
        const aDown = keys["KeyA"]?.isPressed;
        const dDown = keys["KeyD"]?.isPressed;
        const aDownTime = aDown ? keys["KeyA"].keyDownTime : -1;
        const dDownTime = dDown ? keys["KeyD"].keyDownTime : -1;

        let horizontalDir = new Vec3;
        if (aDown || dDown) {
            // moving left or right

            // moving along the X axis
            const rotX = this.getActiveCamera().getWorldTransform().getRotationX();
            // flatten it just in case camera is rolled
            let walkDir = new Vec3({...rotX, y: 0}).normalize();

            if (aDown && aDownTime > dDownTime) {
                walkDir = walkDir.flip();
            }
            horizontalDir = walkDir;
        }

        // add the two directions together to get the actual direction
        const walkDir = forwardDir.plus(horizontalDir).normalize();

        // walk speed and run speed, I'm just trying values to see what feels right
        // these should be parameters of the scene
        const speed = shiftDown ? 7 : 2.5; // m/s
        const distance = speed * this.#deltaTime / 1000; // deltaTime is in ms

        // we're either going to be translating the camera itself or some ancestor node of it
        let translationTarget = this.getActiveCamera();
        if (this.cameraMode === "first-person-embodied" && this.#cameraTranslationNode) {
            translationTarget = this.#cameraTranslationNode;
        }

        // move distance meters in the walkDir direction
        let currentPos = translationTarget.getLocalTranslation();
        currentPos = currentPos.plus(walkDir.times(distance));
        translationTarget.setLocalTranslation(currentPos);
    }

    // for now this only applies to the first-person-embodied camera mode
    // we can also handle first-person mode here
    handleCameraRotation(deltaX_angle, deltaY_angle) {
        if (this.cameraMode === "first-person") {
            const camera = this.getActiveCamera();

            // deltaX_angle is a yaw delta, deltaY_angle is a pitch delta
            // we want to pitch about local X, and we want to yaw about world Y
            // so the new rotation is R = Y * R * X
            // flip both deltas since camera looks down -Z

            camera.setLocalRotationMatrix(Mat4.rotate({angle: -deltaX_angle, axis: "Y"}).times(camera.getLocalRotationMatrix()).times(Mat4.rotate({angle: -deltaY_angle, axis: "X"})));

        } else if (this.cameraMode === "first-person-embodied") {

            // we're going to implement an untwist animation system, to untwist the body after it gets twisted
            // we'll start by implementing a timer that should fire after a period of camera inactivtiy
            // that means we should start a timer here in this function, and cancel the previously running timer if there is one
            // if the timer completes, then we will attach a single shot animation to all of the joints and nodes involved in the camera yawing

            // start with the timer
            // cancel previous timer
            if (this.#untwistTimerId) {
                console.log("timer canceled");
                clearTimeout(this.#untwistTimerId);
            }

            // cancel running single shot animations
            // console.log("canceled animations");
            this.#neckJoint.cancelSingleShotAnimation();
            this.#torsoJoint.cancelSingleShotAnimation();
            this.#bodyNode.cancelSingleShotAnimation();

            console.log("setting 100ms timer");

            // I think the resume bug is likely in SceneNode.animateForward, the timers here are firing just fine
            // although note that we should handle the game being paused by actually pausing this timer, we don't want the timer to time out while the game is paused, see if there is a web api for that, otherwise we can do this ourselves

            // start new timer, use 1000ms for now, but this could be a property of SceneRoot
            this.#untwistTimerId = setTimeout(() => {
                console.log("timer timed out");
                // if this callback gets executed, that means that it has been 1000ms since handleCameraRotation was last called
                // meaning that the user has stopped moving their mouse, and the in-game camera is still
                // right now we are only working with the neck joint, torso joint, and body base node for yawing the camera, but we could work with more in the future

                // for the neck joint and torso joint, whatever their current local yaw is, their target local yaw should be 0
                // for the base node, the target yaw should be calculated from the camera node's world rotation
                // we will set up a single shot animation on all three nodes
                // we need to make sure that those single shot animations can be canceled if the user starts to move the mouse again while they are playing
                // canceling an animation is easy, just set the private property in SceneNode to null
                // alright let's go ahead and set these animations up

                // do we only want to do untwisting for yaw or also for pitch?
                // for the human body it makes sense that it can be twisted and untwisted because we can spin around on our feet, meaning relative to the world Y axis, but we cannot spin around on our local x or z axis, that would be a cartwheel or somersault
                // so if the neck and hips become pitched in a certain way, they will have to stay that way, there is no neutral way of looking up except for lying down
                // that said, I think what we actually are trying to achieve is that if we pitch up or down, this can cause the arms to leave the frame, and while this is accurate, I think it might be annoying to the user for them to look upwards and then lose track of where their hands are
                // anyways, let's start with just yaw, we won't touch the pitch of the neck or torso

                // alright I think this code should work, let's try it out
                // nope totally wrong lol, actually no just a few bugs

                // first bug, when I pause and resume the game, there starts to be a long delay before the animation starts playing, not sure why
                // second bug, the more downward I look, the more issues I see with the camera not staying still as it should during the animation
                // in general I am always seeing the viewport move somewhat, so this is problematic, and I should figure out why
                // it appears in some cases like the camera is actually rolling on local Z, so very not sure why that would be happening
                // is it possible that we're accidentally introducing roll at any point?

                // okay one issue is that

                // const {
                //     delay = 0,
                //     duration = 3000,
                //     unit = "ms",
                //     iterations = 1,
                //     easing = {type: "linear"},
                //     keyframes = [],
                //     direction = "forward",
                //     path = "linear",
                //     startTranslationMatrix = this.translationMatrix,
                //     startRotationMatrix = this.rotationMatrix,
                //     startScaleMatrix = this.scaleMatrix
                // } = animation;

                const animationProps = {
                    duration: 500,
                    easing: "ease-in-out-cubic"
                };

                // animate to zero yaw, keep pitch the same
                // how to do that, could extract the current pitch from the matrix, then make a matrix from that
                // it might be better to pre multiply current rotation matrix with reverse delta to send yaw to 0, let's do that, it might be smoother

                // let's now incorporate the pitch changes too
                // we want to redistribute the pitch from the torso to the neck, trying to get the torso to 0 pitch, if possible, while keeping the camera pointing in the same direction
                // so find the total world pitch of the neck by adding the torso local pitch and the neck local pitch
                // wait, not certain this will work since pitch is relative to local X, I think it will work though, despite that

                const currentNeckPitch = this.#neckJoint.getPitch();
                const currentTorsoPitch = this.#torsoJoint.getPitch();
                const totalPitch = currentNeckPitch + currentTorsoPitch;
                //try to give all the pitch to the neck, but clamp to the neck's preferred limits
                const newNeckPitch = clamp(degreesToRadians(this.#neckJoint.preferredPitchMin), totalPitch, degreesToRadians(this.#neckJoint.preferredPitchMax));
                const deltaPitch = newNeckPitch - currentNeckPitch; // how much pitch will be transferred from the torso to the neck

                // okay this is not having the intended effect, actually it is having the intended effect but it is introducing problems
                // two problems specifically
                // the first is the same problem I had with yawing the body, which is that if the torso and neck are bent far forward such that the camera -z axis is pointing at the feet or legs, then things are going crazy
                // not sure why though because I thought this would be solved by adding up the local pitches

                // the second issue is this having the unwanted effect of making the arms go back to a flat position, which I didn't necessarily want
                // the wrists could be held in place if we wanted, using the same strategy that we're using here, but I think a better approach would be to start investigating neutral poses/positions for the arms, perhaps that could be a property of the scene, a set of keyframes for the arms, or something like that
                // but first let's fix the first issue
                // I see the issue, forget to convert degrees to radians, that fixed it
                // that actually fixed the second issue as well, it was just because the limits weren't being enforced

                // let's take a look at the issue of the timers being weird after resuming the game
                // okay fixed that

                // note: this is getting called during arm control mode, that should probably be turned off, we still need to rework arm control mode to make it go down the chain like what happens for camera rotation

                // console.log({
                //     currentNeckPitch: radiansToDegrees(currentNeckPitch),
                //     currentTorsoPitch: radiansToDegrees(currentTorsoPitch),
                //     totalPitch: radiansToDegrees(totalPitch),
                //     newNeckPitch: radiansToDegrees(newNeckPitch),
                //     deltaPitch: radiansToDegrees(deltaPitch)
                // });

                this.#neckJoint.doSingleAnimation({
                    ...animationProps,
                    keyframes: [
                        {
                            t: 1,
                            rotationMatrix: Mat4.rotate({angle: -this.#neckJoint.getYaw(), axis: "Y"})
                                            .times(this.#neckJoint.getLocalRotationMatrix())
                                            .times(Mat4.rotate({angle: deltaPitch, axis: "X"}))
                        }
                    ]
                });

                // do the same for torso joint

                this.#torsoJoint.doSingleAnimation({
                    ...animationProps,
                    keyframes: [
                        {
                            t: 1,
                            rotationMatrix: Mat4.rotate({angle: -this.#torsoJoint.getYaw(), axis: "Y"})
                                            .times(this.#torsoJoint.getLocalRotationMatrix())
                                            .times(Mat4.rotate({angle: -deltaPitch, axis: "X"}))
                        }
                    ]
                });

                // now do the body's base node
                // we need to calculate the target yaw using the camera's world rotation
                // const targetBodyYaw = cartesianToSpherical(this.getActiveCamera().getWorldTransform().getRotationZ().flip()).phi;
                // const targetBodyYaw = this.#bodyNode.getYaw() + this.#torsoJoint.getYaw() + this.#neckJoint.getYaw();
                // const currentBodyYaw = this.#bodyNode.getYaw();
                // const deltaYaw = targetBodyYaw - currentBodyYaw;
                const deltaYaw = this.#torsoJoint.getYaw() + this.#neckJoint.getYaw();

                // roll is being introduced somehow when we are looking very downward
                // we need to consider the case where the torso and neck are bent forward causing the camera's -z axis to be pointing backward
                // this is causing an issue where if we're looking at our feet, the base is animating like 180 degrees
                // I'm not sure why that would introduce roll though
                // but let's fix that and see if that fixes the roll
                // so what is the solution to this
                // the neck and torso animations are fine, they both still need to animate to 0 yaw
                // it's just the base target yaw that is being calculated wrong
                // is there something we can use other than the camera -z to get the camera's world yaw?
                // we could detect the case where the neck world Z is completely misaligned with the torso world Z
                // misaligned in the sense that the angle between them is greater than the neck joint's yaw limit
                // if misaligned then flip the camera z
                // another idea is we could calculate the target yaw by adding up the local yaw of the base, torso, and neck, that shouldn't have this problem, I think
                // let's try that
                // that worked, it fixed the 180 degree issue, but I'm still noticing that roll gets introduced when you look down
                // this didn't fix the issue of the animation delay after resuming the game, maybe that is caused by the animation step logic looking at time values that were set before the pause, I don't know

                // let's look into the roll issue
                // which node is getting rolled
                // also by the way perhaps this is fault of lerpTransform taking a spherical path for the rotation, which it has to I thought
                // let's log the roll of the neck
                // I'm not seeing any roll on the neck
                // now that I think about it, it actually does make sense that we would observe the camera rolling
                // if your torso is bent forward and you're looking down, then you rotate your neck to the right, then from the world's perspective, the head actually does have roll, about the world Z axis
                // then if you rotate your neck, torso, and body to align them all with what you were looking at, then at the end of the animation, you will be looking at the exact same thing, but from the world's perspective, your head will no longer have any roll about the world Z axis
                // so what we're observing is actually accurate behavior
                // let's print the world roll though
                // my only annoyance is that I am seeing unrolling happening on every untwist animation, after the beginning
                // this is because after the beginning of the game, the torso is going to be pitched to some non zero degree
                // once it's pitched to a non zero degree, we're always going to have a world roll of the neck joint when yawing it
                // I see two possible solutions
                // one is that we actually hold the neck's roll in place, but that seems like a bad idea because I don't want the neck to roll
                // two is that we can animate the torso back to zero degrees of pitch, if its within some threshold
                // if we animate the torso back to 0, we want the camera to remain in place, so we will need to hold in place the world pitch of the neck
                // we should respect the preferred pitch limits of the neck though
                // if the pitch of the torso is 5, and the pitch of the neck is 5, then I think if we sent the torso to 0, we could keep the camera pointing in the same place by sending the neck to 10, as long as 10 is within the preferred limit of the neck
                // so it seems to me like in effect there is a world pitch and yaw of any node that can be gotten by adding up the pitch or yaw of the ancestor nodes
                // and then it also seems to me like you can keep the camera pointing in the same spot by redistributing the world pitch or yaw degrees among the different ancestor nodes of the camera, this would be cool if true, which I think it is
                // even if redistributing all of the pitch to the neck would put it out of range, we could still distribute as many degrees as we can to the neck, in order to reduce the torso pitch as much as we can, and again the reason to do this in the first place is to reduce the amount of world roll the neck will have, also to reduce strain on the lower back

                // console.log(this.#neckJoint.getWorldRoll());

                // console.log({
                //     currentNeckYaw: radiansToDegrees(this.#neckJoint.getYaw()),
                //     currentTorsoYaw: radiansToDegrees(this.#torsoJoint.getYaw()),
                //     currentBodyYaw: radiansToDegrees(currentBodyYaw),
                //     targetBodyYaw: radiansToDegrees(targetBodyYaw)
                // });

                this.#bodyNode.doSingleAnimation({
                    ...animationProps,
                    keyframes: [
                        {
                            t: 1,
                            rotationMatrix: Mat4.rotate({angle: deltaYaw, axis: "Y"}).times(this.#bodyNode.getLocalRotationMatrix())
                        }
                    ]
                });


                // do pitch here
                // attempt to redistribute torso pitch to the neck
                // actually don't do it here, needs to be declared in the same keyframe as the yaw change for torso and neck

            }, 100);


            // begin with the pitch logic, starting at the top of the body with the neck

            const currentNeckPitch = cartesianToSpherical(this.#neckJoint.getLocalRotationMatrix().getRotationZ()).theta - Math.PI / 2;

            const preferredNeckPitchMax = degreesToRadians(this.#neckJoint.preferredPitchMax);
            const preferredNeckPitchMin = degreesToRadians(this.#neckJoint.preferredPitchMin);

            if ((currentNeckPitch < preferredNeckPitchMax && currentNeckPitch > preferredNeckPitchMin) ||
                (currentNeckPitch >= preferredNeckPitchMax && deltaY_angle <= 0) ||
                (currentNeckPitch <= preferredNeckPitchMin && deltaY_angle >= 0)) {
                // console.log("case A");

                // we're in the neck's range, pitch the neck joint
                // we need to post multiply the delta rotation matrix because this is a rotation about local X, R = R * X

                this.#neckJoint.setLocalRotationMatrix(this.#neckJoint.getLocalRotationMatrix().times(Mat4.rotate({angle: deltaY_angle, axis: "X"})));

            } else if ((currentNeckPitch >= preferredNeckPitchMax && deltaY_angle > 0) ||
                       (currentNeckPitch <= preferredNeckPitchMin && deltaY_angle < 0)) {
                // console.log("case B");

                // out of neck range, pitch the torso joint
                // clamp to torso joint's absolute min and max

                const currentTorsoPitch = cartesianToSpherical(this.#torsoJoint.getLocalRotationMatrix().getRotationZ()).theta - Math.PI / 2;
                const newPitch = clamp(degreesToRadians(this.#torsoJoint.pitchMin), currentTorsoPitch + deltaY_angle, degreesToRadians(this.#torsoJoint.pitchMax));

                const newDelta = newPitch - currentTorsoPitch;

                this.#torsoJoint.setLocalRotationMatrix(this.#torsoJoint.getLocalRotationMatrix().times(Mat4.rotate({angle: newDelta, axis: "X"})));
            }

            // now do the yaw logic, starting at the top of the body with the neck

            const currentNeckJointYaw = cartesianToSpherical(this.#neckJoint.getLocalRotationMatrix().getRotationZ()).phi;

            const preferredNeckYawMax = degreesToRadians(this.#neckJoint.preferredYawMax);
            const preferredNeckYawMin = degreesToRadians(this.#neckJoint.preferredYawMin);

            if ((currentNeckJointYaw < preferredNeckYawMax && currentNeckJointYaw > preferredNeckYawMin) ||
                (currentNeckJointYaw >= preferredNeckYawMax && deltaX_angle >= 0) ||
                (currentNeckJointYaw <= preferredNeckYawMin && deltaX_angle <= 0)) {
                // console.log("case 1");

                // within the neck's range, handle by yawing the neck
                // pre multiply the deltat rotation matrix because this is a rotation about world Y, R = Y * R

                this.#neckJoint.setLocalRotationMatrix(Mat4.rotate({angle: -deltaX_angle, axis: "Y"}).times(this.#neckJoint.getLocalRotationMatrix()));

            } else if ((currentNeckJointYaw >= preferredNeckYawMax && deltaX_angle < 0) ||
                       (currentNeckJointYaw <= preferredNeckYawMin && deltaX_angle > 0)) {

                // out of neck range, check if we're in torso range

                const currentTorsoJointYaw = cartesianToSpherical(this.#torsoJoint.getLocalRotationMatrix().getRotationZ()).phi;

                const preferredTorsoYawMax = degreesToRadians(this.#torsoJoint.preferredYawMax);
                const preferredTorsoYawMin = degreesToRadians(this.#torsoJoint.preferredYawMin);

                if ((currentTorsoJointYaw < preferredTorsoYawMax && currentTorsoJointYaw > preferredTorsoYawMin) ||
                    (currentTorsoJointYaw >= preferredTorsoYawMax && deltaX_angle >= 0) ||
                    (currentTorsoJointYaw <= preferredTorsoYawMin && deltaX_angle <= 0)) {
                    // console.log("case 2");

                    // within torso range, yaw the torso

                    this.#torsoJoint.setLocalRotationMatrix(Mat4.rotate({angle: -deltaX_angle, axis: "Y"}).times(this.#torsoJoint.getLocalRotationMatrix()));

                } else if ((currentTorsoJointYaw >= preferredTorsoYawMax && deltaX_angle < 0) ||
                           (currentTorsoJointYaw <= preferredTorsoYawMin && deltaX_angle > 0)) {
                    // console.log("case 3");

                    // out of torso range, yaw the base of the body

                    this.#bodyNode.setLocalRotationMatrix(Mat4.rotate({angle: -deltaX_angle, axis: "Y"}).times(this.#bodyNode.getLocalRotationMatrix()));
                }
            }
        }
    }

    detectSubtreeCollisions() {
        if (this.#isStarted && !this.#isPaused) {
            super.detectSubtreeCollisions();
        }
    }

    // let's set the uniforms that are global for this scene here
    // namely the lights and cameras
    // this is called every frame
    // set global uniforms for all shaders
    draw() {
        // start with the phong shader
        // you need to bind a program before you can set uniforms on it
        const phongShader = this.gl.shaderPrograms.get("phong");
        this.gl.useProgram(phongShader);

        const pointLights = this.getPointLights();
        const spotLights = this.getSpotLights();

        // the fragment shader declares a max number of lights and makes that the array length
        const maxSpotLights = phongShader.uniforms.u_spotLights.length;
        const maxPointLights = phongShader.uniforms.u_pointLights.length;

        // calculate how many lights we're actually passing to the shader
        const spotLightCount = Math.min(spotLights.length, maxSpotLights);
        const pointLightCount = Math.min(pointLights.length, maxPointLights);

        this.gl.uniform1i(phongShader.uniforms.u_spotLightCount, spotLightCount);

        // to fill a uniform that is an array of a struct we need to do it one property at a time
        for (let i = 0; i < spotLightCount; i++) {
            const spotLight = spotLights[i];
            const uniform = phongShader.uniforms.u_spotLights[i];
            this.gl.uniformMatrix4fv(uniform.worldTransform, false, spotLight.getWorldTransform().toArray());
            this.gl.uniform4fv(uniform.color, spotLight.color.toArray());
            this.gl.uniform1f(uniform.innerCutoffAngle, spotLight.innerCutoffAngleDegrees);
            this.gl.uniform1f(uniform.outerCutoffAngle, spotLight.outerCutoffAngleDegrees);
        }

        // now pack the point lights

        this.gl.uniform1i(phongShader.uniforms.u_pointLightCount, pointLightCount);

        for (let i = 0; i < pointLightCount; i++) {
            const pointLight = pointLights[i];
            const uniform = phongShader.uniforms.u_pointLights[i];
            this.gl.uniformMatrix4fv(uniform.worldTransform, false, pointLight.getWorldTransform().toArray());
            this.gl.uniform4fv(uniform.color, pointLight.color.toArray());
        }

        // pass an ambient light color (just handling one for now)
        const ambientLightColor = this.getAmbientLights()[0].color;
        this.gl.uniform4fv(phongShader.uniforms.u_ambientLightColor, ambientLightColor.toArray());

        // let's now pass the view matrix in as a uniform
        // the view matrix is the inverse of the camera's transform matrix
        const camera = this.getActiveCamera();
        const cameraWorldTransform = camera.getWorldTransform();
        const view = cameraWorldTransform.toInverse().toArray();

        this.gl.uniformMatrix4fv(phongShader.uniforms.u_viewMatrix, false, view);

        // also pass in the projection matrix
        const aspectRatio = this.gl.canvas.width / this.gl.canvas.height;
        const perspective = camera.getPerspective(aspectRatio).toArray();

        this.gl.uniformMatrix4fv(phongShader.uniforms.u_projectionMatrix, false, perspective);

        // phong shader needs camera's transform to calculate specular
        this.gl.uniformMatrix4fv(phongShader.uniforms.u_cameraWorldTransform, false, cameraWorldTransform.toArray());


        // bind line shader uniforms here
        const lineShader = this.gl.shaderPrograms.get("line");
        this.gl.useProgram(lineShader);

        // line shader only needs view and perspective uniforms
        this.gl.uniformMatrix4fv(lineShader.uniforms.u_viewMatrix, false, view);
        this.gl.uniformMatrix4fv(lineShader.uniforms.u_projectionMatrix, false, perspective);

        this.gl.useProgram(null);


        // draw children
        super.draw();
    }

    // the most important purpose of this function is to be called above in SceneRoot.draw for construction of the view matrix and perspective projection matrix
    // we can modify the details however we want, as long as a Camera instance is returned
    getActiveCamera() {
        if (this.#activeCamera) return this.#activeCamera;
        const cameras = [];
        this.getSubtreeObjectsOfType(Camera, cameras);
        if (cameras.length > 0) {
            this.#activeCamera = cameras[0];
            return this.#activeCamera;
        }
        this.#activeCamera = new Camera({
            translationMatrix: Mat4.translate({x: 2, y: 1, z: 10}),
            rotationMatrix: new Mat4({lookAt: new Vec3(), from: new Vec3({x: 2, y: 1, z: 10})}),
            parent: this
        });
        return this.#activeCamera;
    }

    setActiveCamera(camera) {
        this.#activeCamera = camera;
    }

    // the following three functions are to be used for handling user input while in first-person-embodied mode
    // there may be instances in the future where we want to switch between the perspective of different people within a scene, but we don't need to handle that case yet

    setCameraPitchNode(sceneNode) {
        this.#cameraPitchNode = sceneNode;
    }

    getCameraPitchNode() {
        return this.#cameraPitchNode;
    }

    setCameraYawNode(sceneNode) {
        this.#cameraYawNode = sceneNode
    }

    getCameraYawNode() {
        return this.#cameraYawNode;
    }

    setCameraTranslationNode(sceneNode) {
        this.#cameraTranslationNode = sceneNode;
    }

    setRightShoulderJoint(joint) {
        this.#rightShoulderJoint = joint;
    }

    getRightShoulderJoint() {
        return this.#rightShoulderJoint;
    }

    setRightWristJoint(joint) {
        this.#rightWristJoint = joint;
    }

    getRightWristJoint(joint) {
        return this.#rightWristJoint;
    }

    setNeckJoint(joint) {
        this.#neckJoint = joint;
    }

    setTorsoJoint(joint) {
        this.#torsoJoint = joint;
    }

    setBodyNode(node) {
        this.#bodyNode = node;
    }

    // note: the following three functions are inefficient, we should not need to traverse the whole scene graph every frame to identify lights
    // we should at all times have an up to date list of lights
    // that means we need to be tracking when lights are added to and removed from the scene
    // we could do that in SceneNode.addChild
    // perhaps any time addChild is called, a message should be relayed to the SceneRoot
    // and maybe not just the SceneRoot, perhaps all SceneNodes should be maintaining lists of the cameras and lights present in their whole subtree
    // and then when a tree is merged into another tree, the root can merge in the lists from the previous root

    getPointLights() {
        const pointLights = [];
        this.getSubtreeObjectsOfType(PointLight, pointLights);
        if (pointLights.length > 0) return pointLights;
        const pointLight = new PointLight({
            translationMatrix: Mat4.translate({y: 5}),
            parent: this
        })
        pointLights.push(pointLight);
        return pointLights;
    }

    getSpotLights() {
        const spotLights = [];
        this.getSubtreeObjectsOfType(SpotLight, spotLights);
        return spotLights;
    }

    getAmbientLights() {
        const ambientLights = [];
        this.getSubtreeObjectsOfType(AmbientLight, ambientLights);
        if (ambientLights.length > 0) return ambientLights;
        const ambientLight = new AmbientLight({
            parent: this
        });
        ambientLights.push(ambientLight);
        return ambientLights;
    }

    // temporary solution, we can do better
    getSpheres() {
        const spheres = [];
        this.getSubtreeObjectsOfType(Sphere, spheres);
        return spheres;
    }

    // I need to come up with some efficient ways of making queries like this
    // it may be that we should just be caching the result of this function and invalidating the cache as needed
    // but that's still not the most efficient
    // the most efficient thing we can do is to be maintaining these lists from the beginning and adding to them or removing from them any time a node's property value changes or a node is created or deleted
    getObstacles() {
        const obstacles = [];

        function pushIfObstacle(sceneNode) {
            // we don't want to put container nodes into this list
            if (sceneNode.isObstacle && sceneNode.isSceneObject()) {
                obstacles.push(sceneNode);
            }
            for (const child of sceneNode.children) {
                pushIfObstacle(child);
            }
        }

        pushIfObstacle(this);

        return obstacles;
    }

    showGrid() {
        if (!this.#grid) {
            this.#grid = new Grid2({
                color: new Color({r: 0, g: 0, b: 0, a: 0.5}),
                isSelectable: false,
                parent: this
            }, this.gl);
        }
        this.#grid.show();
        this.gridVisible = true;
    }

    hideGrid() {
        if (!this.#grid) return;
        this.#grid.hide();
        this.gridVisible = false;
    }

    showAxes() {
        if (!this.#axes) {
            this.#axes = new Axes({
                isSelectable: false,
                parent: this
            }, this.gl);
        }
        this.#axes.show();
        this.axesVisible = true;
    }

    hideAxes() {
        if (!this.#axes) return;
        this.#axes.hide();
        this.axesVisibles = false;
    }

    // this is a default, optional ground
    // we will need the option to provide our own ground for a scene
    showGround() {
        if (!this.#ground) {
            const height = 0.1;
            const yPos = -height / 2;
            const size = 10;
            this.#ground = new Box({
                width: size,
                depth: size,
                height,
                translationMatrix: Mat4.translate({y: yPos}),
                isSelectable: false,
                isObstacle: true,
                color: Color.white,
                parent: this
            }, this.gl);
        }
        this.#ground.show();
        this.groundVisible = true;
    }

    hideGround() {
        if (!this.#ground) return;
        this.#ground.hide();
        this.groundVisible = false;
    }

    getGround() {
        return this.#ground;
    }

    showWalls() {
        if (!this.#walls) {
            const size = 10;
            this.#walls = new Walls({
                wallThickness: 0.1,
                roomWidth: size,
                roomHeight: size,
                roomDepth: size,
                translationMatrix: Mat4.translate({y: size / 2}),
                color: Color.white,
                isSelectable: false,
                isObstacle: true,
                parent: this
            }, this.gl);
        }
        this.#walls.show();
        this.wallsVisible = true;
    }

    hideWalls() {
        if (!this.#walls) return;
        this.#walls.hide();
        this.wallsVisible = false;
    }

    getWalls() {
        return this.#walls;
    }
}






















