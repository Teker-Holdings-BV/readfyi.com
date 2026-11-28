import { BaseEntityProps } from "./base"

export interface SubscriberProps extends BaseEntityProps {
	email: string
	verifiedAt?: Date
	fbc?: string
	fbp?: string
	timezone?: string
	language?: string
}