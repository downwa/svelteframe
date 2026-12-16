// src/routes/svelteframe/lib/profileFormData.ts
// Standardized profile fields shared between SvelteFrame and host application features.

const icons = {
    user: '<path d="M304 128a80 80 0 1 0 -160 0 80 80 0 1 0 160 0zM96 128a128 128 0 1 1 256 0A128 128 0 1 1 96 128zM49.3 464H398.7c-8.9-63.3-63.3-112-129-112H178.3c-65.7 0-120.1 48.7-129 112zM0 482.3C0 383.8 79.8 304 178.3 304h91.4C368.2 304 448 383.8 448 482.3c0 16.4-13.3 29.7-29.7 29.7H29.7C13.3 512 0 498.7 0 482.3z"/>',
    email: '<path d="M20 4H4C2.897 4 2 4.897 2 6V18C2 19.103 2.897 20 4 20H20C21.103 20 22 19.103 22 18V6C22 4.897 21.103 4 20 4ZM20 6V6.511L12 12.734L4 6.512V6H20ZM4 18V9.044L11.386 14.789C11.5611 14.9265 11.7773 15.0013 12 15.0013C12.2227 15.0013 12.4389 14.9265 12.614 14.789L20 9.044L20.002 18H4Z"/>',
    phone: '<path d="M375.8 275.2c-16.4-7-35.4-2.4-46.7 11.4l-33.2 40.6c-46-26.7-84.4-65.1-111.1-111.1L225.3 183c13.8-11.3 18.5-30.3 11.4-46.7l-48-112C181.2 6.7 162.3-3.1 143.6 .9l-112 24C13.2 28.8 0 45.1 0 64v0C0 300.7 183.5 494.5 416 510.9c4.5 .3 9.1 .6 13.7 .8c0 0 0 0 0 0c0 0 0 0 .1 0c6.1 .2 12.1 .4 18.3 .4l0 0c18.9 0 35.2-13.2 39.1-31.6l24-112c4-18.7-5.8-37.6-23.4-45.1l-112-48zM447.7 480C218.1 479.8 32 293.7 32 64v0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0c0-3.8 2.6-7 6.3-7.8l112-24c3.7-.8 7.5 1.2 9 4.7l48 112c1.4 3.3 .5 7.1-2.3 9.3l-40.6 33.2c-12.1 9.9-15.3 27.2-7.4 40.8c29.5 50.9 71.9 93.3 122.7 122.7c13.6 7.9 30.9 4.7 40.8-7.4l33.2-40.6c2.3-2.8 6.1-3.7 9.3-2.3l112 48c3.5 1.5 5.5 5.3 4.7 9l-24 112c-.8 3.7-4.1 6.3-7.8 6.3c-.1 0-.2 0-.3 0z"/>',
    address: '<path d="M298.6 4c-6-5.3-15.1-5.3-21.2 0L5.4 244c-6.6 5.8-7.3 16-1.4 22.6s16 7.3 22.6 1.4L64 235V432c0 44.2 35.8 80 80 80H432c44.2 0 80-35.8 80-80V235l37.4 33c6.6 5.8 16.7 5.2 22.6-1.4s5.2-16.7-1.4-22.6L298.6 4zM96 432V206.7L288 37.3 480 206.7V432c0 26.5-21.5 48-48 48H368V320c0-17.7-14.3-32-32-32H240c-17.7 0-32 14.3-32 32V480H144c-26.5 0-48-21.5-48-48zm144 48V320h96V480H240z"/>'
};

export const profileFields = [
    {
        id: 'fullName',
        label: 'Full Name*',
        type: 'text',
        placeholder: 'John Doe',
        leadingIcon: { viewBox: '0 0 448 512', path: icons.user },
        validation: { required: true, minLength: 3 }
    },
    {
        id: 'companyName',
        label: 'Company Name',
        type: 'text',
        placeholder: 'Acme Corp',
        validation: { required: false }
    },
    {
        id: 'email',
        label: 'Email*',
        type: 'email',
        placeholder: 'contact@example.com',
        leadingIcon: { viewBox: '0 0 24 24', path: icons.email },
        validation: { required: true, pattern: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ }
    },
    {
        id: 'phone',
        label: 'Phone Number*',
        type: 'tel',
        placeholder: '555-123-4567',
        leadingIcon: { viewBox: '0 0 512 512', path: icons.phone },
        validation: { required: true, minLength: 9 }
    },
    {
        id: 'alternatePhone',
        label: 'Alternate Phone',
        type: 'tel',
        placeholder: '555-123-4567',
        leadingIcon: { viewBox: '0 0 512 512', path: icons.phone },
        validation: { required: false }
    },
    {
        id: 'streetAddress',
        label: 'Home Street Address and Unit*',
        type: 'text',
        placeholder: '104 Main Street E',
        leadingIcon: { viewBox: '0 0 576 512', path: icons.address },
        validation: { required: true, minLength: 5 }
    },
    {
        id: 'zipCode',
        label: 'Zip Code*',
        type: 'text',
        placeholder: '12345',
        validation: { required: true, minLength: 5, pattern: /^\d{5}(-\d{4})?$/ }
    },
    {
        id: 'city',
        label: 'City*',
        type: 'text',
        placeholder: 'Springfield',
        validation: { required: true }
    },
    {
        id: 'state',
        label: 'State*',
        type: 'state',
        validation: { required: true, minLength: 2, maxLength: 2, validStateCode: true }
    }
];
